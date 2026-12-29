"""GEDCOM parsing of events: event records → event and event-link dicts.

Births, deaths, burials and residences already fill fields of the person
(see ``gedcom_reader``). They become an event only when they say something
those fields can't hold, such as the place of death.
"""

from __future__ import annotations

import re
from uuid import uuid4

from app.services.interchange.bundles.bundle_types import (
    GedcomEvent,
    GedcomEventLink,
    GedcomMember,
    GedcomRecord,
)
from app.services.interchange.gedcom.gedcom_dates import from_gedcom_date, to_event_date
from app.services.interchange.gedcom.gedcom_event_types import (
    ATTRIBUTE_TAGS,
    EVENT_ID_TAG,
    EVENT_LINK_TAG,
    IMPORTED_FAMILY_TAGS,
    IMPORTED_PERSON_TAGS,
    event_type_from_label,
)
from app.services.interchange.gedcom.gedcom_records import (
    all_child_values,
    child_value,
    record_text,
)

# Column sizes of ``Event``. Files from other programs can exceed them; the
# full text then moves to the description, which has no limit.
_MAX_TYPE = 100
_MAX_LOCATION = 255

_POINTER = re.compile(r"@[^@\s]+@")
_UNNAMED_EVENT = "Event"


def parse_events(
    top_records: list[GedcomRecord],
    xref_to_member_id: dict[str, str],
    members: list[GedcomMember],
) -> tuple[list[GedcomEvent], list[GedcomEventLink]]:
    """Collect the events of all INDI and FAM records."""
    notes = {
        rec["xref"]: record_text(rec)
        for rec in top_records
        if rec["tag"] == "NOTE" and rec["xref"]
    }
    member_by_id = {member["id"]: member for member in members}
    events: list[GedcomEvent] = []
    links: list[GedcomEventLink] = []
    seen_event_ids: set[str] = set()

    for rec in top_records:
        if rec["tag"] == "INDI":
            member_id = xref_to_member_id.get(rec["xref"] or "")
            record_people = [member_id] if member_id else []
            tags = IMPORTED_PERSON_TAGS
        elif rec["tag"] == "FAM":
            # The same two people the couple relation is read from.
            record_people = [
                xref_to_member_id[xref]
                for tag in ("HUSB", "WIFE")
                for xref in [
                    x for x in all_child_values(rec, tag) if x in xref_to_member_id
                ][:1]
            ]
            tags = IMPORTED_FAMILY_TAGS
        else:
            continue

        for child in rec["children"]:
            if child["tag"] != "EVEN" and child["tag"] not in tags:
                continue
            own_id = child_value(child, EVENT_ID_TAG)
            if own_id and own_id in seen_event_ids:
                continue
            event = _parse_event(child, tags, notes)
            if not own_id and not _adds_information(
                child,
                event,
                member_by_id[record_people[0]]
                if rec["tag"] == "INDI" and record_people
                else None,
            ):
                continue
            people = [
                xref_to_member_id[xref]
                for xref in all_child_values(child, EVENT_LINK_TAG)
                if xref in xref_to_member_id
            ] or record_people
            if not people:
                continue
            if own_id:
                seen_event_ids.add(own_id)
            events.append(event)
            links.extend(
                {"event_id": event["id"], "member_id": person}
                for person in dict.fromkeys(people)
            )
    return events, links


def _parse_event(
    record: GedcomRecord, tags: dict[str, str], notes: dict[str, str]
) -> GedcomEvent:
    tag = record["tag"]
    label = (child_value(record, "TYPE") or "").strip()
    value = record["value"].strip()
    if value == "Y" and tag not in ATTRIBUTE_TAGS:
        value = ""  # "It happened", nothing more.
    description: list[str] = []

    if tag == "EVEN":
        event_type = event_type_from_label(label or value) or _UNNAMED_EVENT
        if label and value:
            description.append(value)
    else:
        event_type = tags[tag]
        description += [text for text in (label, value) if text]
    if len(event_type) > _MAX_TYPE:
        description.insert(0, event_type)
        event_type = event_type[:_MAX_TYPE].rstrip()

    for child in record["children"]:
        if child["tag"] == "NOTE":
            text = record_text(child)
            if _POINTER.fullmatch(text):
                text = notes.get(text, "")
            description.append(text)

    location = _location(record)
    if location and len(location) > _MAX_LOCATION:
        _append_once(description, location)
        location = location[:_MAX_LOCATION].rstrip()

    raw_date = child_value(record, "DATE")
    date, exact = to_event_date(from_gedcom_date(raw_date))
    if raw_date and not exact:
        _append_once(description, f"Date: {raw_date}")

    return {
        "id": str(uuid4()),
        "event_type": event_type,
        "date": date,
        "location": location,
        "description": "\n".join(description).strip() or None,
    }


def _append_once(description: list[str], line: str) -> None:
    """Add *line* unless it is there already, as it is after a round trip."""
    if line not in "\n".join(description).split("\n"):
        description.append(line)


def _location(record: GedcomRecord) -> str | None:
    if place := child_value(record, "PLAC"):
        return place.strip() or None
    for child in record["children"]:
        if child["tag"] != "ADDR":
            continue
        parts = record_text(child).split("\n")
        if not any(part.strip() for part in parts):
            parts = [
                child_value(child, tag) or "" for tag in ("ADR1", "CITY", "STAE", "CTRY")
            ]
        return ", ".join(part.strip() for part in parts if part.strip()) or None
    return None


def _adds_information(
    record: GedcomRecord, event: GedcomEvent, person: GedcomMember | None
) -> bool:
    """Whether a record from any program is worth an event of its own."""
    date, location = event["date"], event["location"]
    description = event["description"]
    if person is not None:
        tag = record["tag"]
        # A second, differing birth or death would hide the person's own one
        # on the timeline.
        if tag == "BIRT":
            own_date = to_event_date(person.get("date_of_birth"))[0]
            return date == own_date and _has_note(record, description)
        if tag == "DEAT":
            own_date = to_event_date(person.get("date_of_death"))[0]
            return date == own_date and (bool(location) or _has_note(record, description))
        if tag in ("BURI", "RESI"):
            return bool(date) or _has_note(record, description)
    return bool(date or location or description) or record["tag"] == "EVEN"


def _has_note(record: GedcomRecord, description: str | None) -> bool:
    """Whether the description holds more than an inexact date spelled out."""
    return bool(description) and description != f"Date: {child_value(record, 'DATE')}"
