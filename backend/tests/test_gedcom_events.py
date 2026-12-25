"""Events in GEDCOM files: export, import, and the way back."""

from __future__ import annotations

import pytest
from sqlalchemy import select

from app.models import (
    ContentScope,
    ContentType,
    Document,
    Event,
    EventDocumentLink,
    EventMemberLink,
    Relation,
)
from app.services.interchange.gedcom.gedcom import parse_gedcom, serialize_to_gedcom
from app.services.interchange.gedcom.gedcom_dates import to_event_date
from tests.conftest import API, add_member, auth, make_tree, make_user, wait_for_job

# Karl and Anna are married; Eva is their daughter.
MEMBERS = [
    {
        "id": "karl",
        "first_name": "Karl",
        "gender": "m",
        "date_of_birth": "1850-03-01",
        "birthplace": "Wien",
        "deceased": True,
        "hometown": "Graz",
        "cemetery": "Zentralfriedhof",
    },
    {"id": "anna", "first_name": "Anna", "gender": "f", "date_of_birth": "1855"},
    {
        "id": "eva",
        "first_name": "Eva",
        "gender": "f",
        "date_of_birth": "1880-05-05",
        "date_of_death": "1950",
    },
]
RELATIONS = [
    {"from_member_id": "karl", "to_member_id": "anna", "relation_type": "married"},
    {"from_member_id": "eva", "to_member_id": "karl", "relation_type": "parent"},
    {"from_member_id": "eva", "to_member_id": "anna", "relation_type": "parent"},
]


def _export(*events: tuple, **kwargs) -> str:
    """Export the family with ``(type, date, location, description, people)`` rows."""
    rows, links = [], []
    for index, (event_type, date, location, description, people) in enumerate(events):
        rows.append(
            {
                "id": f"event-{index}",
                "event_type": event_type,
                "date": date,
                "location": location,
                "description": description,
            }
        )
        links += [{"event_id": f"event-{index}", "member_id": p} for p in people]
    return serialize_to_gedcom(
        "Tree", MEMBERS, RELATIONS, events=rows, event_links=links, **kwargs
    )


def _events(text: str) -> list[tuple]:
    """The parsed events in the shape ``_export`` takes, linked by first name."""
    parsed = parse_gedcom(text)
    names = {m["id"]: (m["first_name"] or "").lower() for m in parsed["members"]}
    return [
        (
            event["event_type"],
            event["date"],
            event["location"],
            event["description"],
            [
                names[link["member_id"]]
                for link in parsed["event_links"]
                if link["event_id"] == event["id"]
            ],
        )
        for event in parsed["events"]
    ]


def _record(text: str, xref: str) -> str:
    """The lines of one top-level record."""
    _, _, rest = text.partition(f"0 {xref} ")
    return rest.partition("\n0 ")[0]


def _gedcom(*lines: str) -> str:
    return "\n".join(["0 HEAD", "1 SOUR OtherApp", *lines, "0 TRLR"])


# ---------------------------------------------------------------------------
# Round trip
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "event",
    [
        ("marriage", "1878-05-01", "Linz", "A big\n\nparty", ["karl", "anna"]),
        ("marriage", "1878", None, "Witnessed by Eva", ["karl", "anna", "eva"]),
        ("marriage", "1905", None, "Partner unknown", ["eva"]),
        ("divorce", "1899", None, None, ["karl"]),
        ("birth", "1880-05-05", "Graz", "At home", ["eva"]),
        ("birth", "1880-05-05", "Graz", None, ["anna", "eva"]),
        ("birth", "1799", None, "Nobody's recorded date", ["karl", "anna"]),
        ("death", "1950", "Graz", "In hospital", ["eva"]),
        ("burial", "1911", "Wien", None, ["karl"]),
        ("baptism", "1880-05-12", "Graz", "Godmother Rosa", ["eva"]),
        ("baptism", "1880-05-12", None, None, ["anna", "eva"]),
        ("occupation", "1870", "Wien", "Blacksmith\nMaster since 1875", ["karl"]),
        ("occupation", "1870", None, "x" * 200, ["karl"]),
        ("education", "1860", None, "School", ["karl"]),
        ("military", "1868", None, None, ["karl"]),
        ("immigration", "1900-02", "New York", None, ["karl", "anna"]),
        ("Residence", "1900", "Salzburg", None, ["karl"]),
        ("Umzug ans Meer", "1890", "Triest", None, ["karl", "anna", "eva"]),
        ("occupation", "", None, "Undated", ["anna"]),
    ],
    ids=lambda event: f"{event[0]}-{'-'.join(event[4])}",
)
def test_event_survives_a_round_trip(event):
    text = _export(event)
    assert _events(text) == [event]

    # The people come back as they do without any events.
    volatile = ("id", "deceased")
    plain, with_event = (
        [
            {k: v for k, v in member.items() if k not in volatile}
            for member in parse_gedcom(exported)["members"]
        ]
        for exported in (_export(), text)
    )
    if event[0] in ("birth", "death"):
        # A place only the event knows is a gain, not a change.
        for before, after in zip(plain, with_event, strict=True):
            before["birthplace"] = before["birthplace"] or after["birthplace"]
    assert with_event == plain


def test_export_without_events_is_unchanged_by_the_feature():
    assert "_FT_" not in _export()
    assert "1 MARR Y" in _export()
    assert "1 DEAT Y" in _record(_export(), "@I1@")


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------


def test_marriage_is_written_once_on_the_family():
    text = _export(("marriage", "1878-05-01", "Linz", None, ["karl", "anna"]))
    assert "1 MARR\n2 DATE 01 MAY 1878\n2 PLAC Linz" in _record(text, "@F1@")
    assert text.count("MARR") == 1


def test_birth_event_shares_the_persons_birth_record():
    text = _export(("birth", "1880-05-05", "Graz", "At home", ["anna", "eva"]))
    assert text.count("1 BIRT") == len(MEMBERS)
    assert "2 PLAC Graz\n2 NOTE At home" in _record(text, "@I3@")
    # The mother is linked, but it isn't her birth.
    assert "Graz" not in _record(text, "@I2@")


def test_differing_birth_event_does_not_replace_the_persons_own_date():
    text = _export(("birth", "1851", "Linz", None, ["karl"]))
    karl = _record(text, "@I1@")
    assert karl.index("2 DATE 01 MAR 1850") < karl.index("2 DATE 1851")
    imported = parse_gedcom(text)["members"][0]
    assert imported["date_of_birth"] == "1850-03-01"
    assert imported["birthplace"] == "Wien"


def test_event_documents_become_citations():
    text = _export(
        ("marriage", "1878", None, None, ["karl", "anna"]),
        documents=[{"id": "doc", "title": "Certificate"}],
        event_documents=[
            {"event_id": "event-0", "document_id": "doc"},
            {"event_id": "event-0", "document_id": "not-exported"},
        ],
    )
    assert _record(text, "@F1@").count("2 SOUR @S1@") == 1


def test_event_without_people_is_left_out():
    assert "Fire" not in _export(("Fire", "1900", None, None, ["someone-else"]))


def test_line_breaks_cannot_start_a_new_record():
    text = _export(("Move\n0 @I9@ INDI", "1900", "A\n0 @I8@ INDI", None, ["karl"]))
    assert len(parse_gedcom(text)["members"]) == len(MEMBERS)


# ---------------------------------------------------------------------------
# Files from other programs
# ---------------------------------------------------------------------------


def test_import_reads_events_of_a_foreign_file():
    text = _gedcom(
        "0 @I1@ INDI",
        "1 NAME Karl /Weber/",
        "1 CHR",
        "2 DATE 3 MAR 1850",
        "2 PLAC Wien",
        "1 OCCU Blacksmith",
        "1 EMIG",
        "2 DATE ABT 1871",
        "2 NOTE @N1@",
        "1 EVEN",
        "2 TYPE Military Service",
        "2 DATE FROM 1868 TO 1870",
        "1 EVEN Won the lottery",
        "2 DATE 1890",
        "1 GRAD",
        "2 DATE 1868",
        "2 ADDR Hauptplatz 1",
        "3 CONT 8010 Graz",
        "1 BAPM Y",
        "1 CENS",
        "0 @I2@ INDI",
        "1 NAME Anna /Weber/",
        "0 @F1@ FAM",
        "1 HUSB @I1@",
        "1 WIFE @I2@",
        "1 ENGA",
        "2 DATE 1877",
        "1 MARR",
        "2 TYPE Religious",
        "2 DATE 1 MAY 1878",
        "2 PLAC Linz",
        "0 @N1@ NOTE Left with",
        "1 CONT his brother",
    )
    both = ["karl", "anna"]
    assert _events(text) == [
        ("baptism", "1850-03-03", "Wien", None, ["karl"]),
        ("occupation", "", None, "Blacksmith", ["karl"]),
        (
            "Emigration",
            "1871",
            None,
            "Left with\nhis brother\nDate: ABT 1871",
            ["karl"],
        ),
        ("military", "1868", None, "Date: FROM 1868 TO 1870", ["karl"]),
        ("Won the lottery", "1890", None, None, ["karl"]),
        ("Graduation", "1868", "Hauptplatz 1, 8010 Graz", None, ["karl"]),
        ("Engagement", "1877", None, None, both),
        ("marriage", "1878-05-01", "Linz", "Religious", both),
    ]


def test_import_keeps_what_the_person_fields_already_hold_out_of_events():
    text = _gedcom(
        "0 @I1@ INDI",
        "1 NAME Karl /Weber/",
        "1 BIRT",
        "2 DATE ABT 1850",
        "2 PLAC Wien",
        "1 DEAT",
        "2 DATE 1910",
        "1 BURI",
        "2 PLAC Zentralfriedhof",
        "1 RESI",
        "2 PLAC Graz",
    )
    parsed = parse_gedcom(text)
    assert parsed["events"] == []
    karl = parsed["members"][0]
    assert karl["date_of_birth"] == "ABT 1850"
    assert (karl["cemetery"], karl["hometown"]) == ("Zentralfriedhof", "Graz")


def test_import_keeps_details_the_person_fields_cannot_hold():
    text = _gedcom(
        "0 @I1@ INDI",
        "1 NAME Karl /Weber/",
        "1 DEAT",
        "2 DATE ABT 1910",
        "2 PLAC Linz",
        "2 CAUS Stroke",
        "1 BURI",
        "2 DATE 1910",
        "2 PLAC Zentralfriedhof",
        "1 RESI",
        "2 DATE 1900",
        "2 PLAC Graz",
    )
    assert _events(text) == [
        ("death", "1910", "Linz", "Date: ABT 1910", ["karl"]),
        ("burial", "1910", "Zentralfriedhof", None, ["karl"]),
        ("Residence", "1900", "Graz", None, ["karl"]),
    ]
    karl = parse_gedcom(text)["members"][0]
    assert karl["date_of_death"] == "ABT 1910"
    assert (karl["cemetery"], karl["hometown"]) == ("Zentralfriedhof", "Graz")
    # Health details have an area of their own, which is hidden by default.
    assert "Stroke" not in str(parse_gedcom(text))


def test_import_fits_overlong_values_into_the_event_columns():
    label, place, date = "L" * 150, "P" * 300, "(" + "d" * 60 + ")"
    text = _gedcom(
        "0 @I1@ INDI",
        "1 NAME Karl /Weber/",
        "1 EVEN",
        f"2 TYPE {label}",
        f"2 DATE {date}",
        f"2 PLAC {place}",
    )
    ((event_type, event_date, location, description, _),) = _events(text)
    assert (len(event_type), event_date, len(location)) == (100, "", 255)
    assert description == f"{label}\n{place}\nDate: {date}"


def test_repeated_round_trips_do_not_grow_an_inexact_date():
    text = _gedcom(
        "0 @I1@ INDI",
        "1 NAME Karl /Weber/",
        "1 DEAT",
        "2 DATE BEF 1910",
        "2 PLAC Linz",
    )
    first = parse_gedcom(text)
    again = serialize_to_gedcom(
        "Tree",
        first["members"],
        first["relations"],
        events=first["events"],
        event_links=first["event_links"],
    )
    assert again.count("1 DEAT") == 1
    assert _events(again) == _events(text)


@pytest.mark.parametrize(
    ("stored", "expected"),
    [
        (None, ("", True)),
        ("1950-06-15", ("1950-06-15", True)),
        ("15 JUN 1950", ("1950-06-15", True)),
        ("ABT JUN 1950", ("1950-06", False)),
        ("BET 1950 AND 1955", ("1950", False)),
        ("1 FEB 1731/32", ("1731", False)),
        ("31 FEB 1900", ("1900", False)),
        ("@#DGREGORIAN@ 1 JAN 1900", ("1900-01-01", True)),
        ("@#DJULIAN@ 1 JAN 1700", ("1700-01-01", False)),
        ("@#DHEBREW@ 2 TVT 5758", ("", False)),
        ("(unknown)", ("", False)),
    ],
)
def test_to_event_date(stored, expected):
    assert to_event_date(stored) == expected


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------


def test_api_round_trip_keeps_events(client, db):
    owner = make_user(db, "owner")
    tree = make_tree(db, owner, "Webers")
    for name in ("karl", "anna"):
        add_member(db, tree, name, first_name=name, last_name="Weber")
    at = "2024-01-01"
    db.add_all(
        [
            Relation(
                workspace_id=tree.id,
                from_member_id="karl",
                to_member_id="anna",
                relation_type="married",
            ),
            Event(
                id="wedding",
                workspace_id=tree.id,
                event_type="marriage",
                date="1878-05-01",
                location="Linz",
                created_at=at,
            ),
            Document(
                id="doc",
                workspace_id=tree.id,
                title="Certificate",
                created_at=at,
                updated_at=at,
            ),
        ]
    )
    db.flush()
    db.add_all(
        [
            EventMemberLink(event_id="wedding", member_id="karl"),
            EventMemberLink(event_id="wedding", member_id="anna"),
            EventDocumentLink(event_id="wedding", document_id="doc"),
        ]
    )
    db.commit()

    headers = auth(owner)
    exported = client.get(f"{API}/workspaces/{tree.id}/export-gedcom", headers=headers)
    assert "2 PLAC Linz\n2 SOUR @S1@" in exported.text

    response = client.post(
        f"{API}/workspaces/import-gedcom",
        headers=headers,
        files={"file": ("tree.ged", exported.content, "text/plain")},
    )
    copy_id = wait_for_job(client, headers, response.json()["job_id"])

    base = f"{API}/workspaces/{copy_id}/events"
    (event,) = client.get(base, headers=headers).json()
    assert (event["event_type"], event["date"], event["location"]) == (
        "marriage",
        "1878-05-01",
        "Linz",
    )
    links = client.get(f"{base}/links", headers=headers).json()
    assert len({link["member_id"] for link in links}) == 2
    # Sharing relies on every event having a recorded origin.
    scope = db.scalar(
        select(ContentScope).where(
            ContentScope.content_type == str(ContentType.EVENT),
            ContentScope.content_id == event["id"],
        )
    )
    assert scope is not None
    assert (scope.workspace_id, scope.section_id) == (copy_id, None)
