"""A hidden share area stays out of every response, file, copy and undo (#1101).

One tree is seeded with content in every area. Each row's id and text carry
the area's marker, so any response can be searched for areas that must not
be in it, and for the ones that must.
"""

import base64
import json

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.models import (
    ActivityLog,
    Document,
    DocumentFile,
    DocumentFileText,
    DocumentMemberLink,
    Event,
    EventDocumentLink,
    EventMemberLink,
    GalleryImage,
    GalleryMemberLink,
    GalleryUnknownFace,
    Member,
    MemberDisease,
    MemberFieldCitation,
    MemberTask,
    MemberTaskLink,
    Relation,
    Section,
    SectionMember,
    Story,
    StoryDocumentLink,
    StoryMemberLink,
    Workspace,
    WorkspaceMembership,
    WorkspaceSectionGrant,
)
from app.services import crypto_export
from app.services.media.storage import MEDIA_URL_PREFIX
from app.services.provenance import bind_origin_section
from tests.conftest import (
    API,
    add_member,
    auth,
    make_tree,
    make_user,
    wait_for_job,
)

AREAS = ("gallery", "sources", "stories", "events", "diseases", "tasks")

# Bundle tables that hold rows of an area or point at them.
BUNDLE_TABLES = {
    "gallery": ("gallery_images", "gallery_links", "unknown_faces"),
    "sources": (
        "documents",
        "document_files",
        "document_file_texts",
        "document_member_links",
        "event_document_links",
        "story_document_links",
        "member_field_citations",
    ),
    "stories": ("stories", "story_links", "story_document_links"),
    "events": ("events", "event_links", "event_document_links"),
    "diseases": ("diseases",),
    "tasks": ("tasks", "task_links"),
}

LISTS = {
    "gallery": ("gallery/images", "gallery/links", "gallery/unknown-faces"),
    "sources": ("documents", "documents/search?q=mark", "citations"),
    "stories": ("stories", "stories/links"),
    "events": ("events", "events/links"),
    "diseases": ("diseases",),
    "tasks": ("tasks",),
}

_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9"
    "awAAAABJRU5ErkJggg=="
)


def mark(area: str) -> str:
    return f"mark-{area}"


def marked_areas(text: str) -> set[str]:
    return {area for area in AREAS if mark(area) in text}


def _media(tree: Workspace, filename: str) -> str:
    folder = settings.media_root / tree.id
    folder.mkdir(parents=True, exist_ok=True)
    (folder / filename).write_bytes(_PNG)
    return f"{MEDIA_URL_PREFIX}/{tree.id}/{filename}"


def seed(db, tree: Workspace, *, section_id: str | None = None, key: str = "a") -> str:
    """Two people and one record in every area, all linked to the first."""
    at = "2024-01-01"
    ids = {area: f"{mark(area)}-{key}" for area in AREAS}
    person = f"person-{key}"
    bind_origin_section(db, section_id)
    add_member(
        db,
        tree,
        person,
        first_name="Ada",
        last_name=key,
        date_of_birth="1815-12-10",
        birthplace="London",
        additional_data=f"{mark('stories')} notes",
        image_data=_media(tree, f"{mark('gallery')}-portrait-{key}.png"),
    )
    add_member(db, tree, f"other-{key}", first_name="Bob", last_name=key)
    text = {area: f"{mark(area)} text {key}" for area in AREAS}
    db.add_all(
        [
            GalleryImage(
                id=ids["gallery"],
                workspace_id=tree.id,
                image_data=_media(tree, f"{ids['gallery']}.png"),
                title=text["gallery"],
                uploaded_at=at,
            ),
            Document(
                id=ids["sources"],
                workspace_id=tree.id,
                title=text["sources"],
                created_at=at,
                updated_at=at,
            ),
            Story(
                id=ids["stories"],
                workspace_id=tree.id,
                title=text["stories"],
                content=text["stories"],
                created_at=at,
                updated_at=at,
            ),
            Event(
                id=ids["events"],
                workspace_id=tree.id,
                event_type="other",
                date=at,
                description=text["events"],
                created_at=at,
            ),
            MemberDisease(
                id=ids["diseases"],
                workspace_id=tree.id,
                member_id=person,
                name=text["diseases"],
                carrier_status="affected",
            ),
            MemberTask(
                id=ids["tasks"], workspace_id=tree.id, title=text["tasks"], created_at=at
            ),
        ]
    )
    db.flush()
    db.add(
        DocumentFile(
            id=f"{ids['sources']}-file",
            workspace_id=tree.id,
            document_id=ids["sources"],
            kind="file",
            filename=f"{ids['sources']}.png",
            url=_media(tree, f"{ids['sources']}-file.png"),
            mime_type="image/png",
            size=len(_PNG),
            created_at=at,
        )
    )
    db.flush()
    db.add_all(
        [
            GalleryMemberLink(gallery_image_id=ids["gallery"], member_id=person),
            GalleryUnknownFace(
                id=f"{ids['gallery']}-face",
                gallery_image_id=ids["gallery"],
                x=0.1,
                y=0.1,
                w=0.2,
                h=0.2,
                task_id=ids["tasks"],
            ),
            DocumentFileText(
                document_file_id=f"{ids['sources']}-file",
                workspace_id=tree.id,
                markdown=text["sources"],
                source="manual",
                created_at=at,
                updated_at=at,
            ),
            DocumentMemberLink(document_id=ids["sources"], member_id=person),
            EventDocumentLink(event_id=ids["events"], document_id=ids["sources"]),
            StoryDocumentLink(story_id=ids["stories"], document_id=ids["sources"]),
            MemberFieldCitation(
                id=f"{ids['sources']}-citation",
                workspace_id=tree.id,
                member_id=person,
                field="date_of_birth",
                document_id=ids["sources"],
                document_file_id=f"{ids['sources']}-file",
                quote=text["sources"],
                created_at=at,
                updated_at=at,
            ),
            EventMemberLink(event_id=ids["events"], member_id=person),
            StoryMemberLink(story_id=ids["stories"], member_id=person),
            MemberTaskLink(task_id=ids["tasks"], member_id=person),
        ]
    )
    db.commit()
    bind_origin_section(db, None)
    return person


def set_grant(db, tree, user, *, hidden=(), view=(), section_id=None) -> None:
    """Give ``user`` an editor grant with these areas Hidden and View."""
    fields = {
        "role": "editor",
        "restrictions": sorted(hidden) or None,
        "read_only": sorted(view) or None,
    }
    if section_id is None:
        db.add(WorkspaceMembership(workspace_id=tree.id, user_id=user.id, **fields))
    else:
        db.add(
            WorkspaceSectionGrant(
                workspace_id=tree.id,
                section_id=section_id,
                user_id=user.id,
                **fields,
            )
        )
    db.commit()


def make_section(db, tree, name: str = "Branch") -> str:
    section = Section(
        workspace_id=tree.id, name=name, name_normalized=name.lower(), position=0
    )
    db.add(section)
    db.commit()
    return section.id


def export_bundle(client, tree_id: str, user) -> tuple[bytes, dict]:
    res = client.post(
        f"{API}/workspaces/{tree_id}/export", headers=auth(user), json={}
    )
    assert res.status_code == 200, res.text
    return res.content, crypto_export.decrypt_bundle(res.content, None)


def assert_bundle_hides(bundle: dict, area: str) -> None:
    """Nothing of ``area`` is in the bundle, everything else is."""
    assert marked_areas(json.dumps(bundle)) == set(AREAS) - {area}
    for other, tables in BUNDLE_TABLES.items():
        for table in tables:
            crosses = table in BUNDLE_TABLES[area]
            assert bool(bundle[table]) != (other == area or crosses), table
    person = next(m for m in bundle["members"] if m["first_name"] == "Ada")
    assert (person["image_data"] is None) == (area == "gallery")
    assert (person["additional_data"] is None) == (area == "stories")
    # Birth data is Tree data and always stays.
    assert (person["date_of_birth"], person["birthplace"]) == ("1815-12-10", "London")
    if bundle["unknown_faces"]:
        assert (bundle["unknown_faces"][0]["task_id"] is None) == (area == "tasks")


@pytest.fixture()
def bob(db):
    return make_user(db, "bob")


# -- Reading: one area at Hidden, everything else at Edit --------------------


@pytest.mark.parametrize("hidden", AREAS)
def test_hidden_area_is_not_in_any_list(client, db, owner, tree, bob, hidden):
    person = seed(db, tree)
    set_grant(db, tree, bob, hidden=[hidden])
    base = f"{API}/workspaces/{tree.id}"

    for area, paths in LISTS.items():
        for path in paths:
            res = client.get(f"{base}/{path}", headers=auth(bob))
            if area == hidden:
                assert res.status_code == 404, path
            else:
                assert res.status_code == 200, path
                assert res.json(), path
                assert hidden not in marked_areas(res.text), path

    for path in (
        "members",
        f"members/{person}",
        "members/search?q=Ada",
        "search?q=Ada",
        f"members/neighborhood?root={person}",
        f"members/{person}/merge-preview?other=other-a",
    ):
        res = client.get(f"{base}/{path}", headers=auth(bob))
        assert res.status_code == 200, (path, res.text)
        assert hidden not in marked_areas(res.text), path
    member = client.get(f"{base}/members/{person}", headers=auth(bob)).json()
    assert (member["imageData"] is None) == (hidden == "gallery")
    assert (member["additionalData"] is None) == (hidden == "stories")

    res = client.get(f"{API}/search?q=Ada", headers=auth(bob))
    assert res.json() and hidden not in marked_areas(res.text)


@pytest.mark.parametrize("hidden", AREAS)
def test_export_leaves_out_hidden_area_and_still_imports(
    client, db, owner, tree, bob, hidden
):
    seed(db, tree)
    set_grant(db, tree, bob, hidden=[hidden])

    blob, bundle = export_bundle(client, tree.id, bob)
    assert_bundle_hides(bundle, hidden)

    res = client.post(
        f"{API}/workspaces/import",
        headers=auth(bob),
        files={"file": ("tree.treedb", blob, "application/octet-stream")},
    )
    assert res.status_code == 202
    copy_id = wait_for_job(client, auth(bob), res.json()["job_id"])
    _, reexported = export_bundle(client, copy_id, bob)
    assert_bundle_hides(reexported, hidden)


def test_owner_export_keeps_every_area(client, db, owner, tree):
    seed(db, tree)
    _, bundle = export_bundle(client, tree.id, owner)
    assert marked_areas(json.dumps(bundle)) == set(AREAS)
    assert all(bundle[table] for tables in BUNDLE_TABLES.values() for table in tables)


@pytest.mark.parametrize("hidden", AREAS)
def test_gedcom_leaves_out_hidden_area(client, db, owner, tree, bob, hidden):
    seed(db, tree)
    set_grant(db, tree, bob, hidden=[hidden])
    url = f"{API}/workspaces/{tree.id}/export-gedcom"

    # GEDCOM carries documents, notes and events; the rest is never written.
    written = {"sources", "stories", "events"}
    assert marked_areas(client.get(url, headers=auth(owner)).text) == written
    res = client.get(url, headers=auth(bob))
    assert res.status_code == 200
    assert marked_areas(res.text) == written - {hidden}
    assert ("1 SOUR @" in res.text) == (hidden != "sources")
    # The seeded document is also linked to the seeded event.
    assert ("2 SOUR @" in res.text) == (hidden not in ("sources", "events"))
    assert "10 DEC 1815" in res.text and "London" in res.text

    imported = client.post(
        f"{API}/workspaces/import-gedcom",
        headers=auth(bob),
        files={"file": ("tree.ged", res.content, "text/plain")},
    )
    wait_for_job(client, auth(bob), imported.json()["job_id"])


@pytest.mark.parametrize("hidden", AREAS)
def test_duplicate_leaves_out_hidden_area(client, db, owner, tree, bob, hidden):
    seed(db, tree)
    set_grant(db, tree, bob, hidden=[hidden])

    res = client.post(
        f"{API}/workspaces/merge",
        headers=auth(bob),
        json={"name": "Copy", "source_a": tree.id},
    )
    assert res.status_code == 202, res.text
    copy_id = wait_for_job(client, auth(bob), res.json()["job_id"])
    _, bundle = export_bundle(client, copy_id, bob)
    assert_bundle_hides(bundle, hidden)


@pytest.mark.parametrize("hidden", ["stories", "gallery"])
def test_merging_trees_never_uses_hidden_person_fields(
    client, db, owner, tree, bob, hidden
):
    """The preview, the matching and the choices only know the blanked values."""
    seed(db, tree)
    set_grant(db, tree, bob, hidden=[hidden])
    mine = make_tree(db, bob, "Mine")
    add_member(
        db,
        mine,
        "mine",
        first_name="Ada",
        last_name="a",
        date_of_birth="1815-12-10",
        additional_data="my notes",
    )
    payload = {"source_a": mine.id, "source_b": tree.id}

    res = client.post(
        f"{API}/workspaces/merge/preview", headers=auth(bob), json=payload
    )
    assert res.status_code == 200, res.text
    assert len(res.json()["duplicates"]) == 1
    assert hidden not in marked_areas(res.text)

    field = "additionalData" if hidden == "stories" else "imageData"
    res = client.post(
        f"{API}/workspaces/merge",
        headers=auth(bob),
        json={
            **payload,
            "name": "Both",
            "resolutions": [
                {
                    "member_a_id": "mine",
                    "member_b_id": "person-a",
                    "action": "merge",
                    "fields": {field: "b"},
                }
            ],
        },
    )
    merged_id = wait_for_job(client, auth(bob), res.json()["job_id"])
    _, bundle = export_bundle(client, merged_id, bob)
    assert hidden not in marked_areas(json.dumps(bundle))
    # The source keeps its values.
    db.expire_all()
    person = db.get(Member, "person-a")
    assert person.additional_data and person.image_data


# -- Activity and undo --------------------------------------------------------

_DELETE_PATHS = {
    "gallery": "gallery/images",
    "sources": "documents",
    "stories": "stories",
    "events": "events",
    "diseases": "diseases",
    "tasks": "tasks",
}


def _delete_everything(client, tree, owner) -> None:
    """Log one entry of every kind that can carry an area's content."""
    base = f"{API}/workspaces/{tree.id}"

    def ok(res):
        assert res.status_code < 300, res.text

    # A field diff, a person merge and a person delete, each with everything.
    ok(
        client.patch(
            f"{base}/members/person-a",
            headers=auth(owner),
            json={"additionalData": f"{mark('stories')} changed"},
        )
    )
    ok(
        client.post(
            f"{base}/members/merge",
            headers=auth(owner),
            json={"keep_id": "person-a", "remove_id": "person-b", "fields": {}},
        )
    )
    ok(client.delete(f"{base}/members/person-c", headers=auth(owner)))
    ok(
        client.delete(
            f"{base}/documents/{mark('sources')}-b/files/{mark('sources')}-b-file",
            headers=auth(owner),
        )
    )
    for area, path in _DELETE_PATHS.items():
        ok(client.delete(f"{base}/{path}/{mark(area)}-a", headers=auth(owner)))


def _entry(db, tree, target_type: str, target_id: str | None = None) -> ActivityLog:
    statement = select(ActivityLog).where(
        ActivityLog.workspace_id == tree.id,
        ActivityLog.action == "delete",
        ActivityLog.target_type == target_type,
    )
    if target_id is not None:
        statement = statement.where(ActivityLog.target_id == target_id)
    return db.scalars(statement).one()


_TARGET_OF = {
    "gallery": "gallery_image",
    "sources": "document",
    "stories": "story",
    "events": "event",
    "diseases": "disease",
}


@pytest.mark.parametrize("hidden", AREAS)
def test_activity_never_repeats_a_hidden_area(client, db, owner, tree, bob, hidden):
    for key in "abc":
        seed(db, tree, key=key)
    set_grant(db, tree, bob, hidden=[hidden])
    _delete_everything(client, tree, owner)
    url = f"{API}/workspaces/{tree.id}/activity?limit=100"

    everything = client.get(url, headers=auth(owner))
    assert marked_areas(everything.text) == set(AREAS)

    res = client.get(url, headers=auth(bob))
    assert res.status_code == 200
    assert marked_areas(res.text) == set(AREAS) - {hidden}
    data = res.json()
    assert data["total"] == len(data["entries"])
    # The merge and the person's delete stay, without the hidden rows.
    kinds = [(e["action"], e["target_type"]) for e in data["entries"]]
    assert ("delete", "member") in kinds and kinds.count(("update", "member")) == 2


@pytest.mark.parametrize("area", sorted(_TARGET_OF))
def test_undo_needs_edit_on_the_restored_area(client, db, owner, tree, bob, area):
    seed(db, tree)
    carol = make_user(db, "carol")
    dave = make_user(db, "dave")
    set_grant(db, tree, bob, hidden=[area])
    set_grant(db, tree, carol, view=[area])
    set_grant(db, tree, dave, view=[a for a in ("tree", *AREAS) if a != area])
    record_id = f"{mark(area)}-a"
    res = client.delete(
        f"{API}/workspaces/{tree.id}/{_DELETE_PATHS[area]}/{record_id}",
        headers=auth(owner),
    )
    assert res.status_code == 204
    entry = _entry(db, tree, _TARGET_OF[area])
    undo = f"{API}/workspaces/{tree.id}/activity/{entry.id}/undo"

    assert client.post(undo, headers=auth(bob)).status_code == 404
    assert client.post(undo, headers=auth(carol)).status_code == 403
    # Edit on this one area is all it takes.
    res = client.post(undo, headers=auth(dave))
    assert res.status_code == 200, res.text


@pytest.mark.parametrize("area", ["diseases", "sources", "stories", "gallery"])
def test_undoing_a_person_needs_edit_on_what_comes_back_with_them(
    client, db, owner, tree, bob, area
):
    seed(db, tree)
    set_grant(db, tree, bob, view=[area])
    base = f"{API}/workspaces/{tree.id}"
    assert client.delete(
        f"{base}/members/person-a", headers=auth(owner)
    ).status_code == 204
    entry = _entry(db, tree, "member")
    undo = f"{base}/activity/{entry.id}/undo"

    assert client.post(undo, headers=auth(bob)).status_code == 403
    assert db.get(Member, "person-a") is None
    assert client.post(undo, headers=auth(owner)).status_code == 200


def test_taking_back_your_own_delete_needs_no_other_area(client, db, owner, tree, bob):
    """Deleting a person removes Health records an editor can't see; the same
    editor must be able to bring them back, without learning about them."""
    seed(db, tree)
    set_grant(db, tree, bob, hidden=["diseases"], view=["stories"])
    base = f"{API}/workspaces/{tree.id}"
    assert client.delete(
        f"{base}/members/person-a", headers=auth(bob)
    ).status_code == 204

    res = client.post(
        f"{base}/activity/{_entry(db, tree, 'member').id}/undo", headers=auth(bob)
    )
    assert res.status_code == 200, res.text
    assert "diseases" not in marked_areas(res.text)
    assert db.scalars(select(MemberDisease)).one().member_id == "person-a"


def test_undo_answer_leaves_out_hidden_areas(client, db, owner, tree, bob):
    """Links of a hidden area come back with the person but aren't reported."""
    seed(db, tree)
    set_grant(db, tree, bob, hidden=["tasks", "events"])
    base = f"{API}/workspaces/{tree.id}"
    client.delete(f"{base}/members/person-a", headers=auth(owner))
    client.delete(f"{base}/events/{mark('events')}-a", headers=auth(owner))

    res = client.post(
        f"{base}/activity/{_entry(db, tree, 'member').id}/undo", headers=auth(bob)
    )
    assert res.status_code == 200, res.text
    assert res.json()["restored"].keys() >= {"member", "story_links", "gallery_links"}
    assert not {"task_links", "event_links"} & res.json()["restored"].keys()
    assert marked_areas(res.text) == set()  # the skipped event link names its id
    assert db.scalars(select(MemberTaskLink)).one().member_id == "person-a"

    log = client.get(f"{base}/activity?limit=100", headers=auth(bob)).text
    assert not {"tasks", "events"} & marked_areas(log)


# -- Section shares -----------------------------------------------------------


@pytest.mark.parametrize("hidden", AREAS)
def test_section_share_hides_the_area_and_gets_no_bulk_copies(
    client, db, owner, tree, bob, hidden
):
    section_id = make_section(db, tree)
    person = seed(db, tree, section_id=section_id)
    db.add(SectionMember(section_id=section_id, member_id=person))
    db.commit()
    set_grant(db, tree, bob, hidden=[hidden], section_id=section_id)
    base = f"{API}/workspaces/{tree.id}"

    for area, paths in LISTS.items():
        for path in paths:
            res = client.get(f"{base}/{path}", headers=auth(bob))
            assert res.status_code == (404 if area == hidden else 200), path
            assert hidden not in marked_areas(res.text), path
    for path in (
        "members",
        f"members/{person}",
        f"sections/{section_id}/members",
        "search?q=Ada",
    ):
        res = client.get(f"{base}/{path}", headers=auth(bob))
        assert res.status_code == 200, path
        assert hidden not in marked_areas(res.text), path

    client.delete(
        f"{base}/{_DELETE_PATHS[hidden]}/{mark(hidden)}-a", headers=auth(owner)
    )
    entry = db.scalars(
        select(ActivityLog).where(ActivityLog.action == "delete")
    ).one()
    for res in (
        client.post(f"{base}/export", headers=auth(bob), json={}),
        client.get(f"{base}/export-gedcom", headers=auth(bob)),
        client.get(f"{base}/activity", headers=auth(bob)),
        client.post(f"{base}/activity/{entry.id}/undo", headers=auth(bob)),
        client.post(
            f"{API}/workspaces/merge",
            headers=auth(bob),
            json={"name": "Copy", "source_a": tree.id},
        ),
    ):
        assert res.status_code == 403, res.text


@pytest.mark.parametrize("hidden", AREAS)
def test_section_share_adds_its_area_to_a_whole_tree_share(
    client, db, owner, tree, bob, hidden
):
    """Hidden in the tree but shared in one section: a copy has that section's."""
    section_id = make_section(db, tree)
    inside = seed(db, tree, section_id=section_id, key="in")
    seed(db, tree, key="out")
    db.add(SectionMember(section_id=section_id, member_id=inside))
    db.commit()
    set_grant(db, tree, bob, hidden=[hidden])
    set_grant(db, tree, bob, section_id=section_id)

    _, bundle = export_bundle(client, tree.id, bob)
    res = client.post(
        f"{API}/workspaces/merge",
        headers=auth(bob),
        json={"name": "Copy", "source_a": tree.id},
    )
    copy_id = wait_for_job(client, auth(bob), res.json()["job_id"])
    _, copied = export_bundle(client, copy_id, bob)
    for exported in (bundle, copied):
        text = json.dumps(exported)
        assert f"{mark(hidden)} text in" in text
        assert f"{mark(hidden)} text out" not in text
        people = {m["last_name"]: m for m in exported["members"] if m["birthplace"]}
        assert people["in"]["image_data"] and people["in"]["additional_data"]
        assert bool(people["out"]["image_data"]) == (hidden != "gallery")
        assert bool(people["out"]["additional_data"]) == (hidden != "stories")


# -- Public links -------------------------------------------------------------


def test_public_visitor_with_an_account_gets_no_bulk_copies(
    client, db, owner, tree, bob
):
    """A public link shows a reduced tree; signing in must not widen it."""
    seed(db, tree)
    tree.public_role = "viewer"
    db.commit()
    base = f"{API}/workspaces/{tree.id}"
    assert client.get(f"{base}/members", headers=auth(bob)).status_code == 200
    assert client.post(f"{base}/export", headers=auth(bob), json={}).status_code == 403
    assert client.get(f"{base}/export-gedcom", headers=auth(bob)).status_code == 403
    assert client.get(f"{base}/activity", headers=auth(bob)).status_code == 403


# -- Writing ------------------------------------------------------------------


def _save(client, tree, user, person: str, **changes):
    """Save the whole person the way the edit form does: every field, as last
    loaded by this user."""
    url = f"{API}/workspaces/{tree.id}/members/{person}"
    loaded = client.get(url, headers=auth(user)).json()
    for key in ("id", "workspaceId", "dateOfBirthSort", "dateOfDeathSort"):
        loaded.pop(key, None)
    return client.patch(url, headers=auth(user), json={**loaded, **changes})


@pytest.mark.parametrize(
    ("area", "field", "column"),
    [
        ("stories", "additionalData", "additional_data"),
        ("gallery", "imageData", "image_data"),
    ],
)
def test_saving_a_person_never_touches_hidden_fields(
    client, db, owner, tree, bob, area, field, column
):
    person = seed(db, tree)
    before = getattr(db.get(Member, person), column)
    set_grant(db, tree, bob, hidden=[area])

    for value in (None, "", "replaced"):
        res = _save(client, tree, bob, person, hometown="Paris", **{field: value})
        assert res.status_code == 200, res.text
        assert res.json()[field] is None
    db.expire_all()
    assert getattr(db.get(Member, person), column) == before
    assert db.get(Member, person).hometown == "Paris"


def test_notes_at_view_can_be_resent_but_not_changed(client, db, owner, tree, bob):
    person = seed(db, tree)
    notes = db.get(Member, person).additional_data
    set_grant(db, tree, bob, view=["stories"])

    assert _save(client, tree, bob, person, hometown="Paris").status_code == 200
    for value in ("replaced", None):
        res = _save(client, tree, bob, person, additionalData=value)
        assert res.status_code == 403
    db.expire_all()
    assert db.get(Member, person).additional_data == notes


def test_merging_people_keeps_hidden_fields(client, db, owner, tree, bob):
    """Merging without Stories or Photos drops neither person's notes."""
    seed(db, tree)
    seed(db, tree, key="b")
    set_grant(db, tree, bob, hidden=["stories", "gallery"])
    db.get(Member, "person-b").additional_data = "second notes"
    db.commit()
    res = client.post(
        f"{API}/workspaces/{tree.id}/members/merge",
        headers=auth(bob),
        json={
            "keep_id": "person-a",
            "remove_id": "person-b",
            "fields": {"additionalData": "b", "imageData": "b"},
        },
    )
    assert res.status_code == 200, res.text
    assert res.json()["additionalData"] is None and res.json()["imageData"] is None
    db.expire_all()
    kept = db.get(Member, "person-a")
    assert mark("stories") in kept.additional_data
    assert "second notes" in kept.additional_data
    assert "portrait-a" in kept.image_data


def test_new_person_with_notes_needs_story_edit(client, db, owner, tree, bob):
    set_grant(db, tree, bob, view=["stories"])
    url = f"{API}/workspaces/{tree.id}/members"
    body = {"id": "new", "firstName": "New"}
    res = client.post(url, headers=auth(bob), json={**body, "additionalData": "x"})
    assert res.status_code == 403
    assert client.post(url, headers=auth(bob), json=body).status_code == 201


def test_changing_a_parent_needs_edit_on_that_parent(client, db, owner, tree, bob):
    """A section editor can't link their person to people outside the section."""
    section_id = make_section(db, tree)
    add_member(db, tree, "child", first_name="Child")
    add_member(db, tree, "outside", first_name="Outside")
    db.add(SectionMember(section_id=section_id, member_id="child"))
    db.commit()
    set_grant(db, tree, bob, section_id=section_id)
    url = f"{API}/workspaces/{tree.id}/members/child"
    res = client.patch(url, headers=auth(bob), json={"maternalParentId": "outside"})
    assert res.status_code == 404
    assert db.scalars(select(Relation)).all() == []
    assert client.patch(
        url, headers=auth(bob), json={"firstName": "Renamed", "maternalParentId": None}
    ).status_code == 200


def test_document_uploads_need_document_edit(client, db, owner, tree, bob):
    carol = make_user(db, "carol")
    set_grant(db, tree, bob, view=["sources"])
    set_grant(db, tree, carol)
    url = f"{API}/workspaces/{tree.id}/documents/uploads"
    files = {"file": ("scan.png", _PNG, "image/png")}
    data = {"filename": "scan.png"}
    assert (
        client.post(url, headers=auth(bob), files=files, data=data).status_code == 403
    )
    res = client.post(url, headers=auth(carol), files=files, data=data)
    assert res.status_code == 201, res.text


def test_renaming_a_tree_needs_whole_tree_edit(client, db, owner, tree, bob):
    section_id = make_section(db, tree)
    carol = make_user(db, "carol")
    dave = make_user(db, "dave")
    set_grant(db, tree, bob, section_id=section_id)
    set_grant(db, tree, carol, view=["tree"])
    set_grant(db, tree, dave)
    url = f"{API}/workspaces/{tree.id}"
    for user, status in ((bob, 403), (carol, 403), (dave, 200)):
        res = client.patch(url, headers=auth(user), json={"name": "Renamed"})
        assert res.status_code == status, user.username


def test_place_corrections_need_event_edit(client, db, owner, tree, bob):
    carol = make_user(db, "carol")
    set_grant(db, tree, bob, view=["events"])
    set_grant(db, tree, carol, view=["stories"])
    url = f"{API}/workspaces/{tree.id}/geocode/override"
    body = {"query": "Nowhere", "lat": 1.0, "lon": 2.0}
    assert client.post(url, headers=auth(bob), json=body).status_code == 403
    res = client.post(url, headers=auth(carol), json=body)
    assert res.status_code == 200, res.text


@pytest.mark.parametrize("area", ["events", "stories"])
def test_setting_documents_keeps_links_to_hidden_ones(
    client, db, owner, tree, bob, area
):
    """The editor of an event can't see its documents, so can't drop them."""
    seed(db, tree)
    set_grant(db, tree, bob, hidden=["sources"])
    record = f"{API}/workspaces/{tree.id}/{area}/{mark(area)}-a"
    res = client.put(
        f"{record}/documents", headers=auth(bob), json={"document_ids": []}
    )
    assert res.status_code < 300, res.text
    assert "sources" not in marked_areas(res.text)
    listed = client.get(f"{API}/workspaces/{tree.id}/{area}", headers=auth(owner))
    assert mark("sources") in listed.text
