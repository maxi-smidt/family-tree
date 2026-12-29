"""Hide living people from the visitors of a public link.

A person counts as living unless the tree says otherwise: they are marked
deceased, have a death date, or were born too long ago. Missing or vague dates
count as living, so a gap in the tree never exposes anyone. Undated ancestors
would all be hidden that way, so an undated person also counts as deceased when
one of their descendants was born too long ago to be alive.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable, Iterator, Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Member, Relation
from app.services.workspaces.visibility import WorkspaceAccessContext

# Nobody born more than this many years ago is treated as living.
MAX_LIVING_AGE = 110
# The generic couple type: whether a living person is married or divorced is
# as private as their name.
HIDDEN_COUPLE_TYPE = "partner"

# Kept well under the bound-parameter limits of the supported databases.
_IN_CHUNK = 500
_YEAR = re.compile(r"\b\d{4}\b")
# Dates with no upper bound say nothing about how recent the birth was.
_OPEN_ENDED = re.compile(r">|\b(?:aft|after|from|since|nach|ab|seit)\b", re.IGNORECASE)


def _latest_year(value: str | None) -> int | None:
    """The latest year *value* allows, or ``None`` when it sets no limit."""
    if not value or _OPEN_ENDED.search(value):
        return None
    years = [int(year) for year in _YEAR.findall(value)]
    return max(years, default=None)


def _too_old(birth_year: int) -> bool:
    return datetime.now(UTC).year - birth_year > MAX_LIVING_AGE


def _chunks(ids: Iterable[str]) -> Iterator[list[str]]:
    ordered = sorted(ids)
    for start in range(0, len(ordered), _IN_CHUNK):
        yield ordered[start : start + _IN_CHUNK]


def _with_old_descendants(db: Session, workspace_id: str, undated: set[str]) -> set[str]:
    """Those of *undated* with a descendant who was born too long ago.

    Walks down one generation at a time, and only through people without a
    usable date of their own, so it stays within the undated part of the tree.
    """
    parents: dict[str, set[str]] = defaultdict(set)
    examined = set(undated)
    old: list[str] = []
    frontier = undated
    while frontier:
        following: set[str] = set()
        for chunk in _chunks(frontier):
            rows = db.execute(
                select(
                    Relation.from_member_id,
                    Relation.to_member_id,
                    Member.date_of_birth,
                    Member.date_of_death,
                )
                .join(Member, Member.id == Relation.from_member_id)
                .where(
                    Relation.workspace_id == workspace_id,
                    Relation.relation_type == "parent",
                    Relation.to_member_id.in_(chunk),
                )
            )
            for child_id, parent_id, born, died in rows:
                parents[child_id].add(parent_id)
                if child_id in examined:
                    continue
                examined.add(child_id)
                # Without a birth date, a death still limits when they were born.
                year = _latest_year(born) or _latest_year(died)
                if year is None:
                    following.add(child_id)
                elif _too_old(year):
                    old.append(child_id)
        frontier = following

    found: set[str] = set()
    while old:
        for parent_id in parents[old.pop()]:
            if parent_id not in found:
                found.add(parent_id)
                old.append(parent_id)
    return found


def hidden_member_ids(
    db: Session, context: WorkspaceAccessContext, members: Sequence[Any]
) -> frozenset[str]:
    """The *members* this visitor may only see as "Living".

    ``members`` are rows with at least ``id``, ``deceased``, ``date_of_birth``
    and ``date_of_death``. Costs no query unless someone has no usable date.
    """
    if not context.hide_living:
        return frozenset()
    living: set[str] = set()
    undated: set[str] = set()
    for member in members:
        if member.deceased or (member.date_of_death or "").strip():
            continue
        year = _latest_year(member.date_of_birth)
        if year is None:
            undated.add(member.id)
        elif not _too_old(year):
            living.add(member.id)
    if undated:
        living |= undated - _with_old_descendants(db, context.workspace_id, undated)
    return frozenset(living)


def mask_relations(
    db: Session, context: WorkspaceAccessContext, relations: Sequence[Relation]
) -> list[tuple[str, str, str]]:
    """``(from, to, type)`` for each relation, without the marital status of
    anyone this visitor may only see as "Living"."""
    keys = [(r.from_member_id, r.to_member_id, r.relation_type) for r in relations]
    if not context.hide_living:
        return keys
    ids = {member_id for *ends, kind in keys if kind != "parent" for member_id in ends}
    hidden: set[str] = set()
    for chunk in _chunks(ids):
        rows = db.execute(
            select(
                Member.id, Member.deceased, Member.date_of_birth, Member.date_of_death
            ).where(Member.workspace_id == context.workspace_id, Member.id.in_(chunk))
        ).all()
        hidden |= hidden_member_ids(db, context, rows)
    masked = (
        (from_id, to_id, kind)
        if kind == "parent" or not hidden & {from_id, to_id}
        else (from_id, to_id, HIDDEN_COUPLE_TYPE)
        for from_id, to_id, kind in keys
    )
    # A couple recorded with two types collapses into one relation.
    return list(dict.fromkeys(masked))
