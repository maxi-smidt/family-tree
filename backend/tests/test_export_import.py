import asyncio
import base64
import io
from unittest.mock import patch
from urllib.parse import unquote

import pytest
from fastapi import HTTPException, UploadFile
from sqlalchemy import select

from app.api.routes.export_import import BUNDLE_VERSION, _read_import_file
from app.core.config import settings
from app.models import (
    GalleryImage,
    GalleryMemberLink,
    Member,
    MemberTask,
    MemberTaskLink,
    User,
    Workspace,
)
from app.services import crypto_export
from app.services.media.storage_usage import compute_owner_usage
from tests.conftest import API, auth, make_tree, make_user, share, wait_for_job

_PNG_BYTES = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk"
    "+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
)

# Snapshot of the top-level keys the export bundle carries, per BUNDLE_VERSION.
# If the exported key set changes you MUST bump BUNDLE_VERSION, add a
# migrate_bundle step, and record the new key set here — otherwise an older
# instance would accept a newer bundle at the (unchanged) version gate and
# silently drop the added data. This guard is what would have caught #661.
EXPECTED_BUNDLE_KEYS = {
    3: {
        "version",
        "app_version",
        "exported_at",
        "tree",
        "members",
        "relations",
        "relation_types",
        "diseases",
        "gallery_images",
        "gallery_links",
        "events",
        "event_links",
        "stories",
        "story_links",
        "documents",
        "document_files",
        "document_member_links",
        "event_document_links",
        "story_document_links",
    },
    4: {
        "version",
        "app_version",
        "exported_at",
        "tree",
        "members",
        "relations",
        "relation_types",
        "diseases",
        "tasks",
        "task_links",
        "gallery_images",
        "gallery_links",
        "unknown_faces",
        "events",
        "event_links",
        "stories",
        "story_links",
        "documents",
        "document_files",
        "document_member_links",
        "event_document_links",
        "story_document_links",
    },
    5: {
        "version",
        "app_version",
        "exported_at",
        "tree",
        "members",
        "relations",
        "relation_types",
        "diseases",
        "tasks",
        "task_links",
        "gallery_images",
        "gallery_links",
        "unknown_faces",
        "events",
        "event_links",
        "stories",
        "story_links",
        "documents",
        "document_files",
        "document_member_links",
        "event_document_links",
        "story_document_links",
        "sections",
        "section_members",
        "saved_views",
        "saved_view_sections",
        "saved_view_positions",
    },
}
EXPECTED_BUNDLE_KEYS[6] = EXPECTED_BUNDLE_KEYS[5] | {"document_file_texts"}
EXPECTED_BUNDLE_KEYS[7] = EXPECTED_BUNDLE_KEYS[6] | {"member_field_citations"}


def test_native_export_import_preserves_member_name_details(client, db):
    owner = make_user(db, "native-export-owner")
    tree = make_tree(db, owner, "Name details")
    headers = auth(owner)

    created = client.post(
        f"{API}/workspaces/{tree.id}/members",
        headers=headers,
        json={
            "id": "member-1",
            "firstName": "Anna",
            "middleNames": "Maria Theresia",
            "baptismalName": "Maria",
            "lastName": "Schmidt",
            "gender": "f",
        },
    )
    assert created.status_code == 201

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200

    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "name-details.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text
    workspace_id = wait_for_job(client, headers, imported.json()["job_id"])

    members = client.get(
        f"{API}/workspaces/{workspace_id}/members", headers=headers
    ).json()
    assert len(members) == 1
    assert members[0]["middleNames"] == "Maria Theresia"
    assert members[0]["baptismalName"] == "Maria"


def test_native_export_import_preserves_research_tasks(client, db):
    owner = make_user(db, "task-export-owner")
    tree = make_tree(db, owner, "Task export")
    headers = auth(owner)
    member = Member(id="member-1", workspace_id=tree.id, first_name="Anna")
    db.add(member)
    db.commit()
    db.add_all(
        [
            MemberTask(
                id="task-1",
                workspace_id=tree.id,
                title="Find birth record",
                done=False,
                created_at="2026-01-01T00:00:00Z",
            ),
            MemberTask(
                id="task-2",
                workspace_id=tree.id,
                title="Scan family bible",
                done=True,
                created_at="2026-01-02T00:00:00Z",
                done_at="2026-02-01T00:00:00Z",
            ),
        ]
    )
    db.commit()
    db.add(MemberTaskLink(task_id="task-1", member_id=member.id))
    db.commit()

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200

    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "tasks.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text
    workspace_id = wait_for_job(client, headers, imported.json()["job_id"])

    tasks = client.get(f"{API}/workspaces/{workspace_id}/tasks", headers=headers).json()
    assert {t["title"] for t in tasks} == {"Find birth record", "Scan family bible"}
    by_title = {t["title"]: t for t in tasks}
    assert by_title["Scan family bible"]["member_ids"] == []
    assert by_title["Scan family bible"]["done"] is True
    # The linked task follows its member's remapped id.
    members = client.get(
        f"{API}/workspaces/{workspace_id}/members", headers=headers
    ).json()
    assert by_title["Find birth record"]["member_ids"] == [members[0]["id"]]


def test_native_export_import_preserves_gallery_face_regions(client, db):
    owner = make_user(db, "face-tag-export-owner")
    tree = make_tree(db, owner, "Face tag export")
    headers = auth(owner)
    member = Member(id="member-1", workspace_id=tree.id, first_name="Anna")
    image = GalleryImage(id="image-1", workspace_id=tree.id, title="Portrait")
    link = GalleryMemberLink(
        gallery_image_id=image.id,
        member_id=member.id,
        x=0.1,
        y=0.2,
        w=0.3,
        h=0.4,
    )
    db.add_all([member, image])
    db.commit()
    db.add(link)
    db.commit()

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200
    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "face-tags.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text
    imported_tree_id = wait_for_job(client, headers, imported.json()["job_id"])

    imported_link = db.scalar(
        select(GalleryMemberLink)
        .join(GalleryImage, GalleryImage.id == GalleryMemberLink.gallery_image_id)
        .where(GalleryImage.workspace_id == imported_tree_id)
    )
    assert imported_link is not None
    assert (imported_link.x, imported_link.y, imported_link.w, imported_link.h) == (
        0.1,
        0.2,
        0.3,
        0.4,
    )


def test_export_bundle_includes_provenance(client, db):
    owner = make_user(db, "provenance-export-owner")
    tree = make_tree(db, owner, "Provenance tree")
    headers = auth(owner)

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200

    bundle = crypto_export.decrypt_bundle(exported.content, None)
    assert bundle["version"] == BUNDLE_VERSION
    assert "app_version" in bundle
    assert bundle["app_version"]  # non-empty ("dev" in tests)
    assert "exported_at" in bundle
    assert bundle["exported_at"]


def test_native_export_password_is_sent_in_post_body(client, db):
    owner = make_user(db, "password-export-owner")
    tree = make_tree(db, owner, "Password export")
    headers = auth(owner)

    assert (
        client.get(
            f"{API}/workspaces/{tree.id}/export?password=leaked", headers=headers
        ).status_code
        == 405
    )

    exported = client.post(
        f"{API}/workspaces/{tree.id}/export",
        headers=headers,
        json={"password": "body-only-password"},
    )
    assert exported.status_code == 200
    assert exported.headers["Cache-Control"] == "no-store"
    bundle = crypto_export.decrypt_bundle(exported.content, "body-only-password")
    assert bundle["tree"]["name"] == "Password export"


def test_inspect_returns_provenance(client, db):
    owner = make_user(db, "provenance-inspect-owner")
    tree = make_tree(db, owner, "Inspect provenance")
    headers = auth(owner)

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    result = client.post(
        f"{API}/workspaces/import/inspect",
        headers=headers,
        files={
            "file": (
                "test.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert result.status_code == 200
    data = result.json()
    assert data["password_required"] is False
    assert data["app_version"] is not None
    assert data["exported_at"] is not None
    assert data["bundle_version"] == BUNDLE_VERSION
    assert data["name"] == "Inspect provenance"


def test_import_rejects_future_bundle_version(client, db):
    owner = make_user(db, "future-bundle-owner")
    headers = auth(owner)

    future_bundle = {
        "version": BUNDLE_VERSION + 1,
        "app_version": "99.0.0",
        "exported_at": "2099-01-01T00:00:00",
        "tree": {"name": "Future", "created_at": "2099-01-01T00:00:00"},
        "members": [],
        "relations": [],
        "relation_types": [],
        "diseases": [],
        "gallery_images": [],
        "gallery_links": [],
        "events": [],
        "event_links": [],
        "stories": [],
        "story_links": [],
        "documents": [],
        "document_files": [],
        "document_member_links": [],
        "event_document_links": [],
        "story_document_links": [],
    }
    blob = crypto_export.encrypt_bundle(future_bundle, None)

    resp = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={"file": ("future.treedb", io.BytesIO(blob), "application/octet-stream")},
    )
    assert resp.status_code == 400
    assert "newer version" in resp.json()["detail"]

    resp2 = client.post(
        f"{API}/workspaces/import/inspect",
        headers=headers,
        files={"file": ("future.treedb", io.BytesIO(blob), "application/octet-stream")},
    )
    assert resp2.status_code == 400
    assert "newer version" in resp2.json()["detail"]


def test_import_over_quota_rolls_back_tree_rows_and_media(client, db):
    """A bundle that lands over the owner's quota must leave no trace.

    ``do_import`` writes every row and decodes member/gallery images to disk
    before ``enforce_import_quota`` runs a single full-usage check at the end
    (``app.services.interchange.bundles.tree_bundle_import.enforce_import_quota``);
    on violation it must roll back the DB rows *and* delete the new tree's
    media directory, or a failed import would silently leak storage forever.
    """
    data_url = f"data:image/png;base64,{base64.b64encode(_PNG_BYTES).decode()}"

    owner = make_user(db, "quota-rollback-owner")
    tree = make_tree(db, owner, "Quota rollback source")
    headers = auth(owner)
    db.add(Member(id="m1", workspace_id=tree.id, first_name="Alice", image_data=data_url))
    db.commit()

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200
    baseline_usage = compute_owner_usage(db, owner.id)
    tree_count_before = len(
        list(db.scalars(select(Workspace.id).where(Workspace.owner_id == owner.id)))
    )

    # A quota this small is blown past by the single member row alone, so the
    # already-written tree + media get rejected after the fact.
    db.get(User, owner.id).tree_quota_bytes = 1
    db.commit()

    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "quota-rollback.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text

    job_resp = client.get(f"{API}/jobs/{imported.json()['job_id']}", headers=headers)
    assert job_resp.status_code == 200
    job = job_resp.json()
    assert job["status"] == "failed"
    assert "quota_exceeded" in job["error"]

    tree_count_after = len(
        list(db.scalars(select(Workspace.id).where(Workspace.owner_id == owner.id)))
    )
    assert tree_count_after == tree_count_before
    assert compute_owner_usage(db, owner.id) == baseline_usage


# ---------------------------------------------------------------------------
# Bulk-insert sort-key tests (#433)
# ---------------------------------------------------------------------------


def test_import_preserves_date_of_birth_sort(client, db):
    """Bundle import via bulk inserts must populate date_of_birth_sort correctly."""
    owner = make_user(db, "sort-key-owner")
    tree = make_tree(db, owner, "Sort Key Workspace")
    headers = auth(owner)

    # Create a member with a known birth date.
    resp = client.post(
        f"{API}/workspaces/{tree.id}/members",
        headers=headers,
        json={
            "id": "sort-member-1",
            "firstName": "Karl",
            "lastName": "Sortson",
            "gender": "m",
            "dateOfBirth": "1950-06-15",
        },
    )
    assert resp.status_code == 201

    # Export and re-import.
    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200

    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "sort-key.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text
    new_tree_id = wait_for_job(client, headers, imported.json()["job_id"])

    # Query the DB directly to check the sort column.
    from sqlalchemy import select as sa_select

    member_row = db.scalars(
        sa_select(Member).where(Member.workspace_id == new_tree_id)
    ).first()
    assert member_row is not None
    assert member_row.date_of_birth_sort == "1950-06-15"


def test_import_old_bundle_without_sort_keys_recomputes_them(client, db):
    """Older bundles without date_*_sort must have sort keys recomputed on import."""
    owner = make_user(db, "old-bundle-owner")
    tree = make_tree(db, owner, "Old Bundle Workspace")
    headers = auth(owner)

    resp = client.post(
        f"{API}/workspaces/{tree.id}/members",
        headers=headers,
        json={
            "id": "old-member-1",
            "firstName": "Hans",
            "lastName": "Oldenburg",
            "gender": "m",
            "dateOfBirth": "1880-03-20",
        },
    )
    assert resp.status_code == 201

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200

    # Simulate an older bundle by stripping the sort keys from the member dicts.
    bundle = crypto_export.decrypt_bundle(exported.content, None)
    for m in bundle["members"]:
        m.pop("date_of_birth_sort", None)
        m.pop("date_of_death_sort", None)
    old_blob = crypto_export.encrypt_bundle(bundle, None)

    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "old-bundle.treedb",
                io.BytesIO(old_blob),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text
    new_tree_id = wait_for_job(client, headers, imported.json()["job_id"])

    from sqlalchemy import select as sa_select

    member_row = db.scalars(
        sa_select(Member).where(Member.workspace_id == new_tree_id)
    ).first()
    assert member_row is not None
    # Sort key must be recomputed even though the bundle didn't include it.
    assert member_row.date_of_birth_sort == "1880-03-20"


def test_import_populates_name_normalized_for_workspace_search(client, db):
    """Bundle import bulk-inserts Member rows, bypassing the ORM validator
    that normally derives ``name_normalized`` (#1024) — the import path must
    derive it itself, or the imported member is invisible to search."""
    owner = make_user(db, "search-index-owner")
    tree = make_tree(db, owner, "Search Index Workspace")
    headers = auth(owner)

    resp = client.post(
        f"{API}/workspaces/{tree.id}/members",
        headers=headers,
        json={
            "id": "search-member-1",
            "firstName": "Anna",
            "lastName": "Müller",
            "gender": "f",
        },
    )
    assert resp.status_code == 201

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200

    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "search-index.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text
    new_tree_id = wait_for_job(client, headers, imported.json()["job_id"])

    from sqlalchemy import select as sa_select

    member_row = db.scalars(
        sa_select(Member).where(Member.workspace_id == new_tree_id)
    ).first()
    assert member_row is not None
    assert member_row.name_normalized == "anna müller"

    search = client.get(
        f"{API}/workspaces/{new_tree_id}/search", headers=headers, params={"q": "müller"}
    )
    assert search.status_code == 200
    assert [item["id"] for item in search.json()["items"]] == [member_row.id]


def test_document_round_trip_preserves_files_and_links(client, db):
    """Export → import must reproduce a document, its files, the people it
    mentions, and its event/story links (documents #594)."""
    owner = make_user(db, "doc-round-trip-owner")
    tree = make_tree(db, owner, "Doc Workspace")
    headers = auth(owner)

    member_resp = client.post(
        f"{API}/workspaces/{tree.id}/members",
        headers=headers,
        json={"id": "m1", "firstName": "Ada", "lastName": "Lovelace"},
    )
    assert member_resp.status_code == 201

    event_resp = client.post(
        f"{API}/workspaces/{tree.id}/events",
        headers=headers,
        json={
            "id": "e1",
            "event_type": "birth",
            "date": "1900",
            "created_at": "1900-01-01T00:00:00Z",
        },
    )
    assert event_resp.status_code == 201

    story_resp = client.post(
        f"{API}/workspaces/{tree.id}/stories",
        headers=headers,
        json={"id": "s1", "title": "Tale", "created_at": "1900", "updated_at": "1900"},
    )
    assert story_resp.status_code == 201

    doc_resp = client.post(
        f"{API}/workspaces/{tree.id}/documents",
        headers=headers,
        json={"title": "Census 1900", "description": "notes", "member_ids": ["m1"]},
    )
    assert doc_resp.status_code == 201, doc_resp.text
    document_id = doc_resp.json()["id"]

    file_resp = client.post(
        f"{API}/workspaces/{tree.id}/documents/{document_id}/files",
        headers=headers,
        data={"filename": "scan.txt"},
        files={"file": ("scan.txt", b"hello", "text/plain")},
    )
    assert file_resp.status_code == 201, file_resp.text

    link_resp = client.post(
        f"{API}/workspaces/{tree.id}/documents/{document_id}/links",
        headers=headers,
        json={"url": "https://example.com/record", "filename": "External record"},
    )
    assert link_resp.status_code == 201, link_resp.text

    assert (
        client.put(
            f"{API}/workspaces/{tree.id}/events/e1/documents",
            headers=headers,
            json={"document_ids": [document_id]},
        ).status_code
        == 204
    )

    assert (
        client.put(
            f"{API}/workspaces/{tree.id}/stories/s1/documents",
            headers=headers,
            json={"document_ids": [document_id]},
        ).status_code
        == 204
    )

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200

    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "doc-round-trip.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text
    new_tree_id = wait_for_job(client, headers, imported.json()["job_id"])

    docs = client.get(f"{API}/workspaces/{new_tree_id}/documents", headers=headers).json()
    assert len(docs) == 1
    doc = docs[0]
    assert doc["title"] == "Census 1900"
    assert doc["description"] == "notes"
    assert len(doc["files"]) == 2
    assert {f["kind"] for f in doc["files"]} == {"file", "link"}
    assert len(doc["member_ids"]) == 1
    assert len(doc["event_ids"]) == 1
    assert len(doc["story_ids"]) == 1

    events = client.get(f"{API}/workspaces/{new_tree_id}/events", headers=headers).json()
    assert events[0]["document_ids"] == [doc["id"]]

    stories = client.get(
        f"{API}/workspaces/{new_tree_id}/stories", headers=headers
    ).json()
    assert stories[0]["document_ids"] == [doc["id"]]


def test_import_relations_bulk_path(client, db):
    """Relations must be imported correctly via the bulk-insert path."""
    owner = make_user(db, "bulk-rel-owner")
    tree = make_tree(db, owner, "Bulk Relations Workspace")
    headers = auth(owner)

    parent_resp = client.post(
        f"{API}/workspaces/{tree.id}/members",
        headers=headers,
        json={
            "id": "bulk-parent",
            "firstName": "Parent",
            "lastName": "Bulk",
            "gender": "f",
        },
    )
    assert parent_resp.status_code == 201

    child_resp = client.post(
        f"{API}/workspaces/{tree.id}/members",
        headers=headers,
        json={
            "id": "bulk-child",
            "firstName": "Child",
            "lastName": "Bulk",
            "gender": "m",
        },
    )
    assert child_resp.status_code == 201

    rel_resp = client.post(
        f"{API}/workspaces/{tree.id}/relations",
        headers=headers,
        json={
            "from_member_id": "bulk-child",
            "to_member_id": "bulk-parent",
            "relation_type": "parent",
        },
    )
    assert rel_resp.status_code == 201

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200

    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "bulk-rel.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text
    new_tree_id = wait_for_job(client, headers, imported.json()["job_id"])

    relations_resp = client.get(
        f"{API}/workspaces/{new_tree_id}/relations", headers=headers
    )
    assert relations_resp.status_code == 200
    parent_rels = [r for r in relations_resp.json() if r["relation_type"] == "parent"]
    assert len(parent_rels) == 1


# ---------------------------------------------------------------------------
# Bundle compatibility: schema-version guard + pre-1.7 migration (#661)
# ---------------------------------------------------------------------------


def test_bundle_schema_matches_version_snapshot(client, db):
    """Guard: the exported bundle keys must not drift without a version bump.

    A changed key set at an unchanged BUNDLE_VERSION is exactly what let a v1.6
    bundle pass the ``version > BUNDLE_VERSION`` gate and then drop its data.
    """
    owner = make_user(db, "bundle-schema-owner")
    tree = make_tree(db, owner, "Schema tree")
    headers = auth(owner)

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200
    bundle = crypto_export.decrypt_bundle(exported.content, None)

    assert bundle["version"] == BUNDLE_VERSION
    assert BUNDLE_VERSION in EXPECTED_BUNDLE_KEYS, (
        "Bundle schema version changed without a snapshot. Bump BUNDLE_VERSION, "
        "add a migrate_bundle step, and record the key set in EXPECTED_BUNDLE_KEYS."
    )
    assert set(bundle.keys()) == EXPECTED_BUNDLE_KEYS[BUNDLE_VERSION], (
        "Exported bundle keys drifted from the snapshot for this BUNDLE_VERSION. "
        "If intentional, bump BUNDLE_VERSION and add a migrate_bundle step."
    )


def test_import_pre_v17_bundle_migrates_sources_to_documents(client, db):
    """A pre-1.7 (bundle v2) backup's sources/citations/evidence and story
    attachments must be migrated into Documents on import, not silently dropped
    (#661)."""
    owner = make_user(db, "legacy-bundle-owner")
    tree = make_tree(db, owner, "Legacy tree")
    headers = auth(owner)

    # Real member + story so the exported bundle carries valid member/story rows
    # we can reference from the synthesized legacy sources/attachments.
    assert (
        client.post(
            f"{API}/workspaces/{tree.id}/members",
            headers=headers,
            json={"id": "m1", "firstName": "Ada", "lastName": "Lovelace"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"{API}/workspaces/{tree.id}/stories",
            headers=headers,
            json={
                "id": "st1",
                "title": "A tale",
                "created_at": "1900",
                "updated_at": "1900",
            },
        ).status_code
        == 201
    )

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    bundle = crypto_export.decrypt_bundle(exported.content, None)
    workspace_id = bundle["members"][0]["workspace_id"]
    member_id = bundle["members"][0]["id"]
    story_id = bundle["stories"][0]["id"]

    # Downgrade the freshly exported v3 bundle to a v1.6-shaped v2 bundle: drop
    # the Documents keys and add the legacy source/citation/evidence/attachment
    # keys a pre-1.7 export carried.
    legacy = dict(bundle)
    legacy["version"] = 2
    for key in (
        "documents",
        "document_files",
        "document_member_links",
        "event_document_links",
        "story_document_links",
    ):
        legacy.pop(key, None)
    legacy["sources"] = [
        {
            "id": "src1",
            "workspace_id": workspace_id,
            "title": "Old Source",
            "author": "A. Historian",
            "publication_info": "Vol 3",
            "repository": "Archives",
            "source_date": "1900",
            "notes": "ledger",
            "created_at": "2024-01-01T00:00:00Z",
            "updated_at": "2024-01-01T00:00:00Z",
        }
    ]
    legacy["source_evidence"] = [
        {
            "id": "ev1",
            "workspace_id": workspace_id,
            "source_id": "src1",
            "kind": "file",
            "filename": "scan.txt",
            "url": "data:text/plain;base64,aGVsbG8=",
            "mime_type": "text/plain",
            "size": 5,
            "created_at": "2024-01-01T00:00:00Z",
        }
    ]
    legacy["citations"] = [
        {
            "id": "cit1",
            "workspace_id": workspace_id,
            "source_id": "src1",
            "member_id": member_id,
            "fact_type": "birth",
            "page": "42",
            "detail": "line 3",
            "created_at": "2024-01-01T00:00:00Z",
        }
    ]
    legacy["story_attachments"] = [
        {
            "id": "att1",
            "workspace_id": workspace_id,
            "story_id": story_id,
            "filename": "attach.txt",
            "url": "data:text/plain;base64,d29ybGQ=",
            "mime_type": "text/plain",
            "size": 5,
            "created_at": "2024-03-01T00:00:00Z",
        }
    ]

    blob = crypto_export.encrypt_bundle(legacy, None)
    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={"file": ("legacy.treedb", io.BytesIO(blob), "application/octet-stream")},
    )
    assert imported.status_code == 202, imported.text
    new_tree_id = wait_for_job(client, headers, imported.json()["job_id"])

    docs = client.get(f"{API}/workspaces/{new_tree_id}/documents", headers=headers).json()
    assert len(docs) == 2, docs
    by_title = {d["title"]: d for d in docs}
    assert set(by_title) == {"Old Source", "attach.txt"}

    source_doc = by_title["Old Source"]
    assert source_doc["document_date"] == "1900"
    assert "Author: A. Historian" in source_doc["description"]
    assert "Ada Lovelace — birth, page 42: line 3" in source_doc["description"]
    assert len(source_doc["member_ids"]) == 1
    assert len(source_doc["files"]) == 1
    assert source_doc["files"][0]["kind"] == "file"

    attach_doc = by_title["attach.txt"]
    assert len(attach_doc["story_ids"]) == 1
    assert len(attach_doc["files"]) == 1
    assert attach_doc["files"][0]["kind"] == "file"


def test_native_export_import_preserves_sections_and_saved_views(client, db):
    """A section (with explicit membership) and a saved view referencing it
    must round-trip into the new workspace under fresh ids."""
    owner = make_user(db, "section-export-owner")
    tree = make_tree(db, owner, "Sections tree")
    headers = auth(owner)

    member = client.post(
        f"{API}/workspaces/{tree.id}/members",
        headers=headers,
        json={"id": "m1", "firstName": "Ada", "lastName": "Lovelace"},
    )
    assert member.status_code == 201

    section = client.post(
        f"{API}/workspaces/{tree.id}/sections",
        headers=headers,
        json={"name": "Branch A"},
    )
    assert section.status_code == 201, section.text
    section_id = section.json()["id"]

    assert (
        client.put(
            f"{API}/workspaces/{tree.id}/sections/{section_id}/members",
            headers=headers,
            json={"member_ids": ["m1"]},
        ).status_code
        == 204
    )

    view = client.post(
        f"{API}/workspaces/{tree.id}/saved-views",
        headers=headers,
        json={
            "name": "My view",
            "focus_member_id": "m1",
            "section_ids": [section_id],
        },
    )
    assert view.status_code == 201, view.text
    assert (
        client.patch(
            f"{API}/workspaces/{tree.id}/saved-views/{view.json()['id']}/positions",
            headers=headers,
            json=[{"node_id": "m1", "position_x": 1.0, "position_y": 2.0}],
        ).status_code
        == 204
    )

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200

    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "sections.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text
    new_workspace_id = wait_for_job(client, headers, imported.json()["job_id"])

    new_members = client.get(
        f"{API}/workspaces/{new_workspace_id}/members", headers=headers
    ).json()
    assert len(new_members) == 1
    new_member_id = new_members[0]["id"]
    assert new_member_id != "m1"

    new_sections = client.get(
        f"{API}/workspaces/{new_workspace_id}/sections", headers=headers
    ).json()
    assert len(new_sections) == 1
    assert new_sections[0]["name"] == "Branch A"
    assert new_sections[0]["member_count"] == 1
    new_section_id = new_sections[0]["id"]
    assert new_section_id != section_id

    new_views = client.get(
        f"{API}/workspaces/{new_workspace_id}/saved-views", headers=headers
    ).json()
    assert len(new_views) == 1
    new_view = new_views[0]
    assert new_view["name"] == "My view"
    assert new_view["owner_id"] == str(owner.id)
    assert new_view["focus_member_id"] == new_member_id
    assert new_view["section_ids"] == [new_section_id]
    assert len(new_view["positions"]) == 1
    assert new_view["positions"][0]["node_id"] == new_member_id


def test_export_never_discloses_another_users_saved_view(client, db):
    """An export must only ever carry the exporting user's own saved views —
    the live API already restricts a view to its owner (list_saved_views),
    and a portable bundle file must not be a way around that."""
    owner = make_user(db, "shared-workspace-owner")
    editor = make_user(db, "shared-workspace-editor")
    tree = make_tree(db, owner, "Shared tree")
    share(db, tree, editor, role="editor")

    owner_headers = auth(owner)
    editor_headers = auth(editor)

    owner_view = client.post(
        f"{API}/workspaces/{tree.id}/saved-views",
        headers=owner_headers,
        json={"name": "Owner's private view"},
    )
    assert owner_view.status_code == 201, owner_view.text

    exported = client.post(
        f"{API}/workspaces/{tree.id}/export", headers=editor_headers, json={}
    )
    assert exported.status_code == 200
    bundle = crypto_export.decrypt_bundle(exported.content, None)
    assert bundle["saved_views"] == []
    assert bundle["saved_view_sections"] == []
    assert bundle["saved_view_positions"] == []


def test_native_export_import_preserves_synthetic_saved_view_anchor(client, db):
    """A saved-view position anchored on a synthetic match-group id ("vm_"
    prefix — see SavedViewPosition) names no member, so it must round-trip
    verbatim rather than being dropped as an unresolvable member reference."""
    owner = make_user(db, "anchor-export-owner")
    tree = make_tree(db, owner, "Anchor tree")
    headers = auth(owner)

    view = client.post(
        f"{API}/workspaces/{tree.id}/saved-views",
        headers=headers,
        json={"name": "Anchor view"},
    )
    assert view.status_code == 201, view.text
    view_id = view.json()["id"]

    assert (
        client.patch(
            f"{API}/workspaces/{tree.id}/saved-views/{view_id}/positions",
            headers=headers,
            json=[{"node_id": "vm_group1", "position_x": 5.0, "position_y": 6.0}],
        ).status_code
        == 204
    )

    exported = client.post(f"{API}/workspaces/{tree.id}/export", headers=headers, json={})
    assert exported.status_code == 200

    imported = client.post(
        f"{API}/workspaces/import",
        headers=headers,
        files={
            "file": (
                "anchor.treedb",
                io.BytesIO(exported.content),
                "application/octet-stream",
            )
        },
    )
    assert imported.status_code == 202, imported.text
    new_workspace_id = wait_for_job(client, headers, imported.json()["job_id"])

    new_views = client.get(
        f"{API}/workspaces/{new_workspace_id}/saved-views", headers=headers
    ).json()
    assert len(new_views) == 1
    assert new_views[0]["positions"] == [
        {"node_id": "vm_group1", "position_x": 5.0, "position_y": 6.0}
    ]


def test_inspect_needs_a_signed_in_user(client, db):
    owner = make_user(db, "inspect-owner")
    tree = make_tree(db, owner, "Inspect")
    blob = client.post(
        f"{API}/workspaces/{tree.id}/export", headers=auth(owner), json={}
    ).content
    files = {"file": ("tree.treedb", blob, "application/octet-stream")}
    assert client.post(f"{API}/workspaces/import/inspect", files=files).status_code == 401


@pytest.mark.parametrize(
    ("path", "filename"),
    [
        ("import/inspect", "tree.treedb"),
        ("import", "tree.treedb"),
        ("import-gedcom", "tree.ged"),
    ],
)
def test_import_files_are_size_limited(client, db, monkeypatch, path, filename):
    """An oversized upload is refused before it is read into memory."""
    owner = make_user(db, "limited-owner")
    monkeypatch.setattr(settings, "MAX_IMPORT_UPLOAD_MB", 1)
    url = f"{API}/workspaces/{path}"
    limit = 1024 * 1024

    def send(size: int):
        files = {"file": (filename, b"0" * size, "application/octet-stream")}
        return client.post(url, headers=auth(owner), files=files)

    assert send(limit).status_code != 413
    with patch("starlette.datastructures.UploadFile.read") as read:
        assert send(limit + 1).status_code == 413
    read.assert_not_called()


def test_import_reader_never_reads_past_the_limit(monkeypatch):
    """A size the parser didn't count doesn't lift the limit."""
    monkeypatch.setattr(settings, "MAX_IMPORT_UPLOAD_MB", 1)
    stream = io.BytesIO(b"0" * (3 * 1024 * 1024))
    with pytest.raises(HTTPException) as caught:
        asyncio.run(_read_import_file(UploadFile(stream, size=None)))
    assert caught.value.status_code == 413
    assert stream.tell() == 1024 * 1024 + 1


@pytest.mark.parametrize("name", ["Žižek", "Семья", 'The "Does"', "Weber"])
def test_exports_work_for_any_tree_name(client, db, name):
    owner = make_user(db, "owner")
    tree = make_tree(db, owner, name)
    base = f"{API}/workspaces/{tree.id}"

    for response, extension in (
        (client.post(f"{base}/export", headers=auth(owner), json={}), "treedb"),
        (client.get(f"{base}/export-gedcom", headers=auth(owner)), "ged"),
    ):
        assert response.status_code == 200
        disposition = response.headers["Content-Disposition"]
        _, _, encoded = disposition.partition("filename*=utf-8''")
        filename = unquote(encoded) or disposition.split('"')[1]
        assert filename == f"{name}.{extension}"
