"""How the app's event types and GEDCOM's event tags correspond.

The app knows a fixed set of types ("baptism") plus free-text labels.
GEDCOM knows a fixed set of tags plus ``EVEN`` with a ``TYPE``. Whatever has
no tag of its own travels as ``EVEN``, so no event is lost either way.
"""

from __future__ import annotations

EVENT_ID_TAG = "_FT_EVENT"
"""Marks a record as one of this app's events.

An event that several people share is written once per person; the common id
turns the copies back into one event on import.
"""

EVENT_LINK_TAG = "_FT_LINK"
"""Points at one linked person, written when the record alone doesn't say who."""

# Types whose record sits on a person and has a tag of its own.
PERSON_TAGS: dict[str, str] = {
    "birth": "BIRT",
    "baptism": "BAPM",
    "immigration": "IMMI",
    "occupation": "OCCU",
    "education": "EDUC",
    "death": "DEAT",
    "burial": "BURI",
}

# Types whose record sits on a couple.
COUPLE_TAGS: dict[str, str] = {"marriage": "MARR", "divorce": "DIV"}

# Attributes carry their content as the line value ("1 OCCU Blacksmith").
ATTRIBUTE_TAGS: frozenset[str] = frozenset({"OCCU", "EDUC"})
MAX_ATTRIBUTE_VALUE = 90

# Labels for predefined types written as EVEN, where they differ from the type.
_TYPE_LABELS: dict[str, str] = {"military": "Military service"}

# Standard tags without a predefined type: they become custom events, and
# custom events with exactly this label go back to the tag.
_LABELLED_PERSON_TAGS: dict[str, str] = {
    "CENS": "Census",
    "CONF": "Confirmation",
    "CREM": "Cremation",
    "EMIG": "Emigration",
    "FCOM": "First communion",
    "GRAD": "Graduation",
    "NATU": "Naturalization",
    "ORDN": "Ordination",
    "PROB": "Probate",
    "RESI": "Residence",
    "RETI": "Retirement",
    "WILL": "Will",
}

IMPORTED_PERSON_TAGS: dict[str, str] = {
    **{tag: event_type for event_type, tag in PERSON_TAGS.items()},
    **_LABELLED_PERSON_TAGS,
    # Read only: writing them would change what else the file says.
    "ADOP": "Adoption",
    "CHR": "baptism",
    "CHRA": "baptism",
    "_MILT": "military",
    "_MILI": "military",
}

IMPORTED_FAMILY_TAGS: dict[str, str] = {
    **{tag: event_type for event_type, tag in COUPLE_TAGS.items()},
    "ANUL": "Annulment",
    "CENS": "Census",
    "DIVF": "Divorce filed",
    "ENGA": "Engagement",
    "MARB": "Marriage banns",
    "MARC": "Marriage contract",
    "MARL": "Marriage license",
    "MARS": "Marriage settlement",
    "RESI": "Residence",
}

_TAG_BY_LABEL = {label.lower(): tag for tag, label in _LABELLED_PERSON_TAGS.items()}

_TYPE_BY_LABEL: dict[str, str] = {
    **{name: name for name in (*PERSON_TAGS, *COUPLE_TAGS, *_TYPE_LABELS)},
    **{label.lower(): name for name, label in _TYPE_LABELS.items()},
}


def tag_and_label(event_type: str) -> tuple[str, str | None]:
    """The tag for an event on a person, and its ``TYPE`` when that is EVEN."""
    key = event_type.strip().lower()
    tag = PERSON_TAGS.get(key) or _TAG_BY_LABEL.get(key)
    return (tag, None) if tag else generic_tag_and_label(event_type)


def generic_tag_and_label(event_type: str) -> tuple[str, str]:
    """``EVEN`` with a readable ``TYPE``, for events that fit no other tag."""
    key = event_type.strip().lower()
    if key in _TYPE_BY_LABEL:
        return "EVEN", _TYPE_LABELS.get(key, key.capitalize())
    return "EVEN", event_type


def event_type_from_label(label: str) -> str:
    """The app's event type for an ``EVEN``'s ``TYPE``."""
    return _TYPE_BY_LABEL.get(label.strip().lower(), label.strip())
