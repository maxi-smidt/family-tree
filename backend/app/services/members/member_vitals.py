"""Vital-event mirroring and parent-slot reconciliation for member saves.

Shared by the single-member update workflow (``member_update``) and member
merge (``app.api.routes.members``), since both need to keep the derived
birth/death events and the explicit parent slots consistent after a member's
fields change.
"""

from dataclasses import dataclass
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.db.base import utcnow_iso
from app.models import (
    ContentType,
    Event,
    EventMemberLink,
    Member,
    Relation,
    Workspace,
)
from app.models.user import User
from app.services.events import delete_event_with_undo
from app.services.provenance import origin_section, scope_of
from app.services.workspaces.visibility import (
    WorkspaceAccessContext,
    resolve_access_context,
)

# Which member field each mirrored event type follows.
VITAL_DATE_FIELDS = {"birth": "date_of_birth", "death": "date_of_death"}


def event_updates_allowed(
    db: Session, tree: Workspace, user: User, section_id: str | None = None
) -> bool:
    """Whether this editor may change events originating in ``section_id``.

    Member dates are core data, while Events is an area of its own that can be
    hidden from or read-only for an editor, per grant. A member save must never
    fail or reach past that level because of the derived vital events.
    """
    context = resolve_access_context(db, tree, user)
    return context.can_write_scope(section_id, domain="events")


def _event_writable(db: Session, tree: Workspace, user: User, event: Event) -> bool:
    scope = scope_of(db, ContentType.EVENT, event.id)
    return event_updates_allowed(
        db, tree, user, scope.section_id if scope is not None else None
    )


def _other_linked_members(
    db: Session, event_id: str, same_person: set[str]
) -> list[Member]:
    return list(
        db.scalars(
            select(Member)
            .join(EventMemberLink, EventMemberLink.member_id == Member.id)
            .where(
                EventMemberLink.event_id == event_id,
                Member.id.not_in(same_person),
            )
        )
    )


def own_vital_event(
    db: Session,
    tree: Workspace,
    member: Member,
    event_type: str,
    recorded_date: str | None,
    *,
    merge_partner_id: str | None = None,
) -> Event | None:
    """The birth/death event that is about *member*, or ``None``.

    An event can link several people, e.g. a child's birth that also names the
    mother, so a link alone does not make it this member's. It is theirs when
    nobody else is linked. A shared event is theirs only when it carries the
    date recorded on the member (``recorded_date``) and no other linked person
    has that same date, and only when exactly one event qualifies.

    ``merge_partner_id`` names a second record for the same person, whose links
    therefore do not make an event shared.
    """
    same_person = {member.id}
    if merge_partner_id is not None:
        same_person.add(merge_partner_id)
    sole: list[Event] = []
    shared: list[Event] = []
    for event in db.scalars(
        select(Event)
        .join(EventMemberLink, EventMemberLink.event_id == Event.id)
        .where(
            Event.workspace_id == tree.id,
            Event.event_type == event_type,
            EventMemberLink.member_id == member.id,
        )
        .order_by(Event.id)
    ).all():
        others = _other_linked_members(db, event.id, same_person)
        if not others:
            sole.append(event)
        elif (
            recorded_date
            and event.date == recorded_date
            and all(
                getattr(other, VITAL_DATE_FIELDS[event_type]) != recorded_date
                for other in others
            )
        ):
            shared.append(event)
    # Matching the recorded date is the strongest sign, so prefer it.
    for event in sole:
        if recorded_date and event.date == recorded_date:
            return event
    if len(shared) == 1:
        return shared[0]
    return sole[0] if sole else None


def is_shared_event(db: Session, event: Event, member_ids: set[str]) -> bool:
    """Whether someone outside *member_ids* is linked to *event*."""
    return bool(_other_linked_members(db, event.id, member_ids))


def sync_vital_event(
    db: Session,
    tree: Workspace,
    member: Member,
    event_type: str,
    date: str | None,
    location: str | None,
    *,
    user: User,
    previous_date: str | None,
    previous_location: str | None,
) -> bool:
    """Keep one member's own birth/death event aligned with a changed date or
    place, and report whether an event was changed.

    Does nothing when neither value changed, or when *user* may not edit the
    event. Someone else's event that merely links this member is never touched
    (see ``own_vital_event``).
    """
    date_changed = (date or None) != (previous_date or None)
    if not date_changed and (location or None) == (previous_location or None):
        return False
    existing = own_vital_event(db, tree, member, event_type, previous_date)
    if existing is not None and not _event_writable(db, tree, user, existing):
        return False
    if not date:
        # Clearing the date removes the event, but never one other people are
        # linked to; the snapshot makes it undoable from the activity log.
        if (
            existing is None
            or not date_changed
            or is_shared_event(db, existing, {member.id})
        ):
            return False
        delete_event_with_undo(db, tree=tree, user=user, event=existing)
        return True
    if existing is not None:
        # Do not replace the row: its description and linked documents
        # are user-authored details preserved by #659. The location is
        # only backfilled while still empty, so an existing (possibly
        # user-authored) location is never silently overwritten (#769).
        changed = False
        if date_changed and existing.date != date:
            existing.date = date
            changed = True
        if location and not existing.location:
            existing.location = location
            changed = True
        return changed
    if not event_updates_allowed(db, tree, user, origin_section(db)):
        return False
    event = Event(
        id=str(uuid4()),
        workspace_id=tree.id,
        event_type=event_type,
        date=date,
        location=location,
        created_at=utcnow_iso(),
    )
    db.add(event)
    db.flush()
    db.add(EventMemberLink(event_id=event.id, member_id=member.id))
    return True


@dataclass(frozen=True)
class MergeVitals:
    """One vital-event type of a member pair, read before the pair is merged."""

    event_type: str
    # The event that stays, and the recorded values it mirrored so far.
    survivor: Event | None
    recorded_date: str | None
    recorded_location: str | None
    # The removed record's own event, redundant next to ``survivor``.
    duplicate: Event | None


def plan_merge_vitals(
    db: Session, tree: Workspace, keep: Member, remove: Member
) -> list[MergeVitals]:
    """Find the pair's own birth/death events before a merge re-points links.

    Afterwards every event of either record is linked to the survivor and can
    no longer be told apart from, say, a child's birth both parents share.
    """
    plans = []
    for event_type, place in (("birth", "birthplace"), ("death", "cemetery")):
        date_field = VITAL_DATE_FIELDS[event_type]
        kept = own_vital_event(
            db,
            tree,
            keep,
            event_type,
            getattr(keep, date_field),
            merge_partner_id=remove.id,
        )
        removed = own_vital_event(
            db,
            tree,
            remove,
            event_type,
            getattr(remove, date_field),
            merge_partner_id=keep.id,
        )
        source = remove if kept is None and removed is not None else keep
        duplicate = (
            removed
            if kept is not None
            and removed is not None
            and removed.id != kept.id
            and not is_shared_event(db, removed, {keep.id, remove.id})
            else None
        )
        plans.append(
            MergeVitals(
                event_type=event_type,
                survivor=kept or removed,
                recorded_date=getattr(source, date_field),
                recorded_location=getattr(source, place),
                duplicate=duplicate,
            )
        )
    return plans


def sync_merged_vitals(
    db: Session,
    tree: Workspace,
    merged: Member,
    plans: list[MergeVitals],
    *,
    user: User,
) -> None:
    """Drop the pair's duplicate birth/death event and align the one that stays.

    Call after ``merge_members_in_place``. ``sync_vital_event`` expects one own
    event per type (#812).
    """
    db.flush()
    for plan in plans:
        duplicate = plan.duplicate
        if duplicate is not None and _event_writable(db, tree, user, duplicate):
            delete_event_with_undo(db, tree=tree, user=user, event=duplicate)
            db.flush()
        date = getattr(merged, VITAL_DATE_FIELDS[plan.event_type])
        if not date:
            continue  # merging never erases an event
        sync_vital_event(
            db,
            tree,
            merged,
            plan.event_type,
            date,
            merged.birthplace if plan.event_type == "birth" else merged.cemetery,
            user=user,
            previous_date=plan.recorded_date,
            previous_location=plan.recorded_location,
        )


def sync_parent_slots(
    db: Session,
    tree: Workspace,
    context: WorkspaceAccessContext,
    member: Member,
    paternal_changed: bool,
    paternal_parent_id: str | None,
    maternal_changed: bool,
    maternal_parent_id: str | None,
) -> None:
    """Apply explicit parent-slot changes without touching extra parent rows.

    The persisted relation model has no slot column.  We reconstruct the two
    slots with the same gender-first rule as the frontend, then replace only a
    slot the request explicitly changed.  Replaying the same payload is a
    no-op, which keeps retries idempotent.

    A parent link belongs to both people, so changing one needs Edit on the
    parent too, as adding or removing the relation itself does. A parent
    outside the caller's sections was never shown to them: their client
    resends that slot as empty, which must not remove the link.
    """
    relations = list(
        db.scalars(
            select(Relation).where(
                Relation.workspace_id == tree.id,
                Relation.from_member_id == member.id,
                Relation.relation_type == "parent",
            )
        ).all()
    )
    parent_ids = [relation.to_member_id for relation in relations]
    parents = {
        parent.id: parent
        for parent in db.scalars(
            select(Member).where(
                Member.workspace_id == tree.id, Member.id.in_(parent_ids)
            )
        ).all()
    }

    paternal_current: str | None = None
    maternal_current: str | None = None
    for parent_id in parent_ids:
        gender = parents.get(parent_id).gender if parent_id in parents else None
        if gender == "m" and paternal_current is None:
            paternal_current = parent_id
        elif gender == "f" and maternal_current is None:
            maternal_current = parent_id
    for parent_id in parent_ids:
        if parent_id in {paternal_current, maternal_current}:
            continue
        if paternal_current is None:
            paternal_current = parent_id
        elif maternal_current is None:
            maternal_current = parent_id

    for changed, previous, replacement in (
        (paternal_changed, paternal_current, paternal_parent_id),
        (maternal_changed, maternal_current, maternal_parent_id),
    ):
        if not changed:
            continue
        if replacement == previous:
            continue
        if (
            replacement is None
            and previous is not None
            and not context.can_read_member(db, previous)
        ):
            continue
        for parent_id in (previous, replacement):
            if parent_id is not None and db.get(Member, parent_id) is not None:
                context.require_write_member(db, parent_id)
        if previous is not None:
            relation = db.get(Relation, (tree.id, member.id, previous, "parent"))
            if relation is not None:
                db.delete(relation)
        if replacement is None:
            continue
        parent = parents.get(replacement)
        if parent is None:
            parent = db.scalar(
                select(Member).where(
                    Member.id == replacement,
                    Member.workspace_id == tree.id,
                )
            )
        if parent is None:
            raise NotFoundError("parent_id not found in this tree")
        if db.get(Relation, (tree.id, member.id, replacement, "parent")) is None:
            db.add(
                Relation(
                    workspace_id=tree.id,
                    from_member_id=member.id,
                    to_member_id=replacement,
                    relation_type="parent",
                )
            )
