"""GEDCOM serialization of events.

``plan_events`` decides where each event belongs: a couple's marriage on their
FAM record, a person's own birth, death or burial on the line that already
states it, everything else on every linked person.
"""

from __future__ import annotations

from collections.abc import Collection
from dataclasses import dataclass, field

from app.services.interchange.bundles.bundle_types import (
    GedcomEvent,
    GedcomEventDocumentLink,
    GedcomEventLink,
    GedcomMember,
)
from app.services.interchange.gedcom.gedcom_dates import to_event_date, to_gedcom_date
from app.services.interchange.gedcom.gedcom_event_types import (
    ATTRIBUTE_TAGS,
    COUPLE_TAGS,
    EVENT_ID_TAG,
    EVENT_LINK_TAG,
    MAX_ATTRIBUTE_VALUE,
    PERSON_TAGS,
    generic_tag_and_label,
    tag_and_label,
)
from app.services.interchange.gedcom.gedcom_records import note_lines, single_line

_VITAL_DATE_FIELDS = {"birth": "date_of_birth", "death": "date_of_death"}


@dataclass
class PlacedEvent:
    """One event as it appears on one record."""

    event: GedcomEvent
    tag: str
    label: str | None = None
    # Everyone linked, when that isn't simply who the record is about.
    link_xrefs: list[str] = field(default_factory=list)


@dataclass
class EventPlan:
    by_member: dict[str, list[PlacedEvent]] = field(default_factory=dict)
    by_family: dict[frozenset[str], list[PlacedEvent]] = field(default_factory=dict)
    event_xrefs: dict[str, str] = field(default_factory=dict)
    source_xrefs: dict[str, list[str]] = field(default_factory=dict)

    def take_vital(
        self, member_id: str, tag: str, date: str | None, place: str | None
    ) -> PlacedEvent | None:
        """Remove and return the event that says the same as the person's own
        *date* and *place*, so both can share one record."""
        placed_events = self.by_member.get(member_id, [])
        for placed in placed_events:
            event = placed.event
            location = single_line(event.get("location"))
            if (
                placed.tag == tag
                and _same_or_missing(to_event_date(date)[0], event.get("date"))
                and _same_or_missing(place, location)
            ):
                placed_events.remove(placed)
                return placed
        return None


def _same_or_missing(left: str | None, right: str | None) -> bool:
    return not left or not right or left == right


def plan_events(
    events: list[GedcomEvent],
    event_links: list[GedcomEventLink],
    event_documents: list[GedcomEventDocumentLink],
    members: list[GedcomMember],
    families: Collection[frozenset[str]],
    member_xref: dict[str, str],
    source_xref: dict[str, str],
) -> EventPlan:
    """Assign every linked event to the records it is written on."""
    plan = EventPlan()
    for link in event_documents:
        if xref := source_xref.get(link["document_id"]):
            plan.source_xrefs.setdefault(link["event_id"], []).append(xref)

    member_order = {member["id"]: index for index, member in enumerate(members)}
    member_by_id = {member["id"]: member for member in members}
    people_by_event: dict[str, list[str]] = {}
    for event_link in event_links:
        if event_link["member_id"] in member_by_id:
            people_by_event.setdefault(event_link["event_id"], []).append(
                event_link["member_id"]
            )
    couples_by_person: dict[str, list[frozenset[str]]] = {}
    for couple in families:
        if len(couple) == 2 and couple <= member_by_id.keys():
            for person in couple:
                couples_by_person.setdefault(person, []).append(couple)

    ordered = sorted(events, key=lambda event: (event.get("date") or "", event["id"]))
    for event in ordered:
        people = sorted(
            people_by_event.get(event["id"], []), key=member_order.__getitem__
        )
        if not people:
            continue  # GEDCOM has no place for an event about nobody.
        plan.event_xrefs[event["id"]] = f"E{len(plan.event_xrefs) + 1}"
        all_links = [member_xref[person] for person in people]
        event_type = event["event_type"].strip().lower()

        if event_type in COUPLE_TAGS:
            couple = _couple_of(people, couples_by_person)
            if couple is not None:
                links = [] if couple == set(people) else all_links
                plan.by_family.setdefault(couple, []).append(
                    PlacedEvent(event, COUPLE_TAGS[event_type], link_xrefs=links)
                )
                continue

        owners = _owners(event, event_type, people, member_by_id)
        if owners:
            tag, label = tag_and_label(event["event_type"])
        else:
            owners = people
            tag, label = generic_tag_and_label(event["event_type"])
        for owner in owners:
            links = [] if people == [owner] else all_links
            plan.by_member.setdefault(owner, []).append(
                PlacedEvent(event, tag, label, links)
            )
    return plan


def _couple_of(
    people: list[str], couples_by_person: dict[str, list[frozenset[str]]]
) -> frozenset[str] | None:
    """The one couple a marriage or divorce is about.

    Both partners are linked, or a single person who only ever had one partner
    (the same reading the family charts use).
    """
    if len(people) == 1:
        own = couples_by_person.get(people[0], [])
        return own[0] if len(own) == 1 else None
    linked = set(people)
    couples = {
        couple
        for person in people
        for couple in couples_by_person.get(person, [])
        if couple <= linked
    }
    return couples.pop() if len(couples) == 1 else None


def _owners(
    event: GedcomEvent,
    event_type: str,
    people: list[str],
    member_by_id: dict[str, GedcomMember],
) -> list[str]:
    """Whose records may carry the event's own tag; empty when that is unclear.

    A child's birth can also link the mother, and giving her a second BIRT
    would be wrong. Birth and death belong to whoever has that date recorded.
    """
    if len(people) == 1:
        return people
    if date_field := _VITAL_DATE_FIELDS.get(event_type):
        return [
            person
            for person in people
            if event.get("date")
            and to_event_date(member_by_id[person].get(date_field))[0] == event["date"]
        ]
    if event_type in ("baptism", "burial") or event_type in COUPLE_TAGS:
        return []
    return people


def write_vital(
    lines: list[str],
    plan: EventPlan,
    member_id: str,
    event_type: str,
    date: str | None,
    place: str | None,
    empty_value: str | None = None,
) -> None:
    """Write a person's birth, death or burial, merged with its event.

    ``empty_value`` is the line value that asserts the event when there is
    nothing else to say; without one, nothing is written then.
    """
    tag = PERSON_TAGS[event_type]
    placed = plan.take_vital(member_id, tag, date, place)
    if placed is not None:
        date = date or placed.event.get("date")
        place = place or single_line(placed.event.get("location"))
    gedcom_date = to_gedcom_date(date)
    if not (gedcom_date or place or placed):
        if empty_value:
            lines.append(f"1 {tag} {empty_value}")
        return
    lines.append(f"1 {tag}")
    if gedcom_date:
        lines.append(f"2 DATE {gedcom_date}")
    if place:
        lines.append(f"2 PLAC {place}")
    if placed is not None:
        _write_details(lines, plan, placed, placed.event.get("description"))


def write_events(
    lines: list[str], plan: EventPlan, placed_events: list[PlacedEvent]
) -> None:
    for placed in placed_events:
        event = placed.event
        description = event.get("description")
        header = f"1 {placed.tag}"
        if placed.tag in ATTRIBUTE_TAGS and description:
            first, *rest = note_lines(description)
            if first and len(first) <= MAX_ATTRIBUTE_VALUE:
                header += f" {first}"
                description = "\n".join(rest)
        lines.append(header)
        if placed.label:
            lines.append(f"2 TYPE {single_line(placed.label)}")
        if gedcom_date := to_gedcom_date(single_line(event.get("date"))):
            lines.append(f"2 DATE {gedcom_date}")
        if place := single_line(event.get("location")):
            lines.append(f"2 PLAC {place}")
        _write_details(lines, plan, placed, description)


def _write_details(
    lines: list[str], plan: EventPlan, placed: PlacedEvent, description: str | None
) -> None:
    if description and description.strip():
        first, *rest = note_lines(description)
        lines.append(f"2 NOTE {first}")
        lines.extend(f"3 CONT {line}" for line in rest)
    event_id = placed.event["id"]
    lines.extend(f"2 SOUR {xref}" for xref in plan.source_xrefs.get(event_id, []))
    lines.append(f"2 {EVENT_ID_TAG} {plan.event_xrefs[event_id]}")
    lines.extend(f"2 {EVENT_LINK_TAG} {xref}" for xref in placed.link_xrefs)
