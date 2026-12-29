"""The single visibility resolver (#984).

Members, the neighborhood graph, and every content domain (events, stories,
documents, diseases, tasks, gallery) ask one ``WorkspaceAccessContext`` what
they may see or change, instead of each route inventing its own filter on
top of #993's grants and #1023's content provenance. Building the context is
the only place a principal's grants are turned into a resolved boundary;
every consumer below evaluates that same boundary rather than re-deriving
one.

Whole-workspace operations such as export, copy, and activity history require
workspace-wide access. Media serving checks the visibility of the referencing
record.

Two visibility rules feed every method here:

- A member is visible to a scoped (non-unrestricted) caller only when it is
  assigned to one of their granted sections (``SectionMember``). An
  unassigned member is workspace-wide territory, not a default any scoped
  grant reaches.
- A content record (``ContentScope``) with no section (workspace-wide
  origin) is visible to anyone with *any* access to the workspace; a scoped
  record is visible only to a workspace-wide grant holder or a grant naming
  that section specifically. Mirrors ``app.services.provenance.scope_audience``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from sqlalchemy import ColumnElement, or_, select
from sqlalchemy.orm import Session

from app.core.exceptions import AccessDeniedError, NotFoundError
from app.models import ContentScope, ContentType, Member, SectionMember, User, Workspace
from app.services.workspaces.grants import Grant, resolve_grant, user_grants
from app.services.workspaces.public_links import resolve_public_grant_for_read

PUBLIC_PRINCIPAL = "public"

# The share area each kind of content belongs to (#1101).
CONTENT_AREAS: dict[ContentType, str] = {
    ContentType.EVENT: "events",
    ContentType.STORY: "stories",
    ContentType.DOCUMENT: "sources",
    ContentType.GALLERY_IMAGE: "gallery",
    ContentType.TASK: "tasks",
    ContentType.DISEASE: "diseases",
}


@dataclass(frozen=True)
class WorkspaceAccessContext:
    """The resolved read/write boundary for one principal in one workspace."""

    workspace_id: str
    principal: str  # a user id, or PUBLIC_PRINCIPAL
    is_owner_or_admin: bool
    grants: tuple[Grant, ...] = field(default_factory=tuple)
    # Public links expose a reduced member surface, even for signed-in visitors.
    via_public: bool = False
    # The link shows living people only as "Living" (``services.members.living``).
    hide_living: bool = False

    @property
    def unrestricted(self) -> bool:
        """Whole-workspace visibility: owner, admin, or a workspace-wide grant."""
        return self.is_owner_or_admin or any(g.section_id is None for g in self.grants)

    @property
    def scoped_section_ids(self) -> frozenset[str]:
        """Every section named by one of this principal's grants.

        A section grant may still allow areas hidden by a workspace grant.
        """
        return frozenset(g.section_id for g in self.grants if g.section_id is not None)

    def visible_section_ids(self, *, domain: str | None = None) -> frozenset[str] | None:
        """Sections visible in this area, or None for unrestricted visibility."""
        if domain is None or self.is_owner_or_admin:
            return None if self.unrestricted else self.scoped_section_ids
        workspace_grant = self.grant_for(None)
        if workspace_grant is not None and domain not in workspace_grant.restrictions:
            return None
        return frozenset(
            sid
            for sid in self.scoped_section_ids
            if (grant := self.grant_for(sid)) is not None
            and domain not in grant.restrictions
        )

    def require_full_workspace_read(self) -> None:
        """Authorize an operation that cannot return a section-filtered result.

        A public link shows a reduced version of the tree, so it never
        authorizes the whole of it.
        """
        if self.via_public or not self.unrestricted:
            raise AccessDeniedError("Workspace-wide access is required")

    # -- read: sections/content -------------------------------------------

    def can_read_scope(self, section_id: str | None) -> bool:
        """Whether a record originating in ``section_id`` is visible.

        ``None`` (workspace-wide origin) is always visible to a resolved
        context — reaching this method at all means the principal has *some*
        access to the workspace.
        """
        if section_id is None or self.unrestricted:
            return True
        return section_id in self.scoped_section_ids

    def content_filter(
        self,
        content_type: ContentType,
        id_column: ColumnElement,
        *,
        domain: str | None = None,
    ) -> ColumnElement | None:
        """A WHERE clause selecting only rows of ``content_type`` this context
        may read.

        ``domain``, when given, additionally requires that the grant
        *governing each section* not restrict it — ``require_domain`` only
        checked this coarsely (denying the whole route if *every* grant
        restricts the domain); a caller who passes that gate can still hold
        one grant that restricts a domain and another, for a different
        section, that doesn't, and each section's content must honor its own
        governing grant rather than the caller's most permissive one.

        ``None`` means no filter is needed — the common case, and the only
        one before any section grant or domain restriction exists.
        """
        allowed_sections = self.visible_section_ids(domain=domain)
        if allowed_sections is None:
            return None

        conditions = []
        # Workspace-origin content is visible to section-only collaborators.
        # A workspace grant hiding the area overrides this default.
        if not self.unrestricted:
            conditions.append(ContentScope.section_id.is_(None))
        if allowed_sections:
            conditions.append(ContentScope.section_id.in_(allowed_sections))
        if not conditions:
            return id_column.in_(())
        return id_column.in_(
            select(ContentScope.content_id).where(
                ContentScope.content_type == str(content_type),
                or_(*conditions),
            )
        )

    def hides_area(self, area: str) -> bool:
        """Whether every grant this principal holds hides ``area``."""
        return (
            not self.is_owner_or_admin
            and bool(self.grants)
            and all(area in g.restrictions for g in self.grants)
        )

    def readable_content(
        self, content_type: ContentType, id_column: ColumnElement
    ) -> list[ColumnElement]:
        """WHERE clauses keeping only readable content of ``content_type``.

        Unlike ``content_filter`` this also covers the coarse "every grant
        hides the area" case that ``require_domain`` handles for a route of
        its own, so it is safe wherever one area's rows are read as part of
        something else (an export, a copy, another record's links).
        ``id_column`` may be a foreign key onto the content.
        """
        area = CONTENT_AREAS[content_type]
        if self.hides_area(area):
            return [id_column.in_(())]
        condition = self.content_filter(content_type, id_column, domain=area)
        return [] if condition is None else [condition]

    # -- read: members -------------------------------------------------------

    def member_filter(self, *, domain: str | None = None) -> ColumnElement | None:
        """A WHERE clause selecting only visible members. ``None`` = no filter.

        ``domain``, when given, keeps only members reached through a grant
        that doesn't hide it — e.g. ``"gallery"`` for whose portraits may be
        shown (#1101).
        """
        return self._members_in_sections(self.visible_section_ids(domain=domain))

    def editable_member_filter(self) -> ColumnElement | None:
        """Batch equivalent of can_write_member(mode="edit") for tree layout."""
        if self.can_write_scope(None, domain="tree"):
            return None
        sections = frozenset(
            sid
            for sid in self.scoped_section_ids
            if self.can_write_scope(sid, domain="tree")
        )
        return self._members_in_sections(sections)

    @staticmethod
    def _members_in_sections(sections: frozenset[str] | None) -> ColumnElement | None:
        if sections is None:
            return None
        if not sections:
            return Member.id.in_(())
        return Member.id.in_(
            select(SectionMember.member_id).where(SectionMember.section_id.in_(sections))
        )

    def member_section_ids(self, db: Session, member_id: str) -> set[str]:
        return set(
            db.scalars(
                select(SectionMember.section_id).where(
                    SectionMember.member_id == member_id
                )
            )
        )

    def can_read_member(self, db: Session, member_id: str) -> bool:
        if self.unrestricted:
            return True
        return bool(self.member_section_ids(db, member_id) & self.scoped_section_ids)

    def require_read_member(self, db: Session, member_id: str) -> None:
        if not self.can_read_member(db, member_id):
            raise NotFoundError("Member not found")

    # -- write ----------------------------------------------------------------

    def grant_for(self, section_id: str | None) -> Grant | None:
        if self.is_owner_or_admin:
            return None
        return resolve_grant(self.grants, section_id)

    def can_write_scope(
        self, section_id: str | None, *, domain: str | None = None
    ) -> bool:
        if self.is_owner_or_admin:
            return True
        grant = self.grant_for(section_id)
        return grant is not None and grant.can_edit(domain)

    def require_write_scope(
        self, section_id: str | None, *, domain: str | None = None
    ) -> None:
        if not self.can_write_scope(section_id, domain=domain):
            raise AccessDeniedError("Read-only access to this section")

    def require_write_area(self, area: str) -> None:
        """Authorize work in ``area`` before it belongs to any one section:
        Edit in the whole tree or in at least one section is enough."""
        if self.is_owner_or_admin or any(
            self.can_write_scope(g.section_id, domain=area) for g in self.grants
        ):
            return
        raise AccessDeniedError("Read-only access to this area")

    def require_write_content(
        self,
        db: Session,
        content_type: ContentType,
        content_id: str,
        *,
        domain: str | None = None,
    ) -> ContentScope | None:
        """Load ``content_id``'s scope, 404 if unreadable, 403 if unwritable."""
        scope = db.get(ContentScope, (str(content_type), content_id))
        section_id = scope.section_id if scope is not None else None
        if not self.can_read_scope(section_id):
            raise NotFoundError(f"{content_type.value.capitalize()} not found")
        self.require_write_scope(section_id, domain=domain)
        return scope

    def can_write_member(
        self,
        db: Session,
        member_id: str,
        *,
        mode: Literal["edit", "delete"] = "edit",
        domain: str = "tree",
    ) -> bool:
        """Whether this context may change ``member_id``.

        ``edit``: any editor grant reaching one of the member's sections is
        enough — the canonical record changes in every section it belongs
        to, readable or not. ``delete``/merge is stricter: it removes the
        record from every section at once, so it requires an editor grant
        (or ownership) covering *all* of them.
        """
        if self.is_owner_or_admin or self.can_write_scope(None, domain=domain):
            return True
        sections = self.member_section_ids(db, member_id)
        if not sections:
            return False
        if mode == "edit":
            return any(self.can_write_scope(sid, domain=domain) for sid in sections)
        return all(self.can_write_scope(sid, domain=domain) for sid in sections)

    def require_write_member(
        self,
        db: Session,
        member_id: str,
        *,
        mode: Literal["edit", "delete"] = "edit",
        domain: str = "tree",
    ) -> None:
        if not self.can_read_member(db, member_id):
            raise NotFoundError("Member not found")
        if not self.can_write_member(db, member_id, mode=mode, domain=domain):
            raise AccessDeniedError("Read-only access to this member's scope")

    # -- fingerprint ------------------------------------------------------

    def fingerprint_parts(self) -> tuple[object, ...]:
        """Everything that must invalidate a cursor/cache entry when it changes."""
        return (
            self.principal,
            self.is_owner_or_admin,
            tuple(
                sorted(
                    (
                        g.id,
                        g.section_id or "",
                        g.role,
                        ",".join(g.restrictions),
                        ",".join(g.read_only),
                    )
                    for g in self.grants
                )
            ),
        )


def resolve_access_context(
    db: Session,
    tree: Workspace,
    user: User | None,
    *,
    public_token: str | None = None,
) -> WorkspaceAccessContext:
    """Build the ``WorkspaceAccessContext`` for one request.

    Assumes the caller already passed the coarse read/write gate in
    ``app.api.deps`` — this only resolves *which* records that access
    reaches, never whether access exists at all.
    """
    if user is not None:
        if user.is_admin or user.id == tree.owner_id:
            return WorkspaceAccessContext(tree.id, user.id, True)
        grants = tuple(user_grants(db, tree.id, user.id))
        if grants:
            return WorkspaceAccessContext(tree.id, user.id, False, grants)
        # No explicit membership or grant at all: the coarse gate
        # (`app.api.deps._resolve_workspace`'s ``role is None`` branch) can
        # still have admitted this authenticated user through a public
        # grant, exactly as it would an anonymous caller — fall through and
        # resolve that grant instead of returning an empty, all-denying
        # context for someone the gate already let in.

    principal = user.id if user is not None else PUBLIC_PRINCIPAL
    grant = resolve_public_grant_for_read(db, tree, public_token)
    if grant is None:
        # The coarse gate should already have rejected this request; resolve
        # to no access rather than raising from inside a read-side helper.
        return WorkspaceAccessContext(tree.id, principal, False)
    if grant.section_id is None:
        return WorkspaceAccessContext(
            tree.id, principal, True, via_public=True, hide_living=grant.hide_living
        )
    public_grant = Grant(
        id=f"public:{grant.id}", section_id=grant.section_id, role="viewer"
    )
    return WorkspaceAccessContext(
        tree.id,
        principal,
        False,
        (public_grant,),
        via_public=True,
        hide_living=grant.hide_living,
    )
