"""Tests for per-tree storage usage calculation and quota enforcement."""

import base64
import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import inspect
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import QuotaExceeded
from app.services.media.storage import (
    MEDIA_URL_PREFIX,
    _tree_media_dir,
    delete_workspace_media,
    trash_media,
)
from app.services.media.storage_usage import (
    _media_bytes,
    _tree_model_bytes,
    check_full_usage_quota,
    check_media_quota,
    check_workspace_quota,
    compute_owner_usage,
    compute_usage,
    media_warning,
    owner_quotas,
)
from tests.conftest import API, add_member, auth, make_tree, make_user

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _write_fake_media(workspace_id: str, filename: str, content: bytes) -> str:
    """Write a fake media file and return its path string."""
    path = _tree_media_dir(workspace_id) / filename
    path.write_bytes(content)
    return str(path)


def _make_tiny_png_data_url() -> str:
    """Return a minimal 1×1 PNG as a data URL."""
    # 1×1 red PNG (binary-safe minimal PNG)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02"
        b"\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\x0f\x00"
        b"\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    b64 = base64.b64encode(png_bytes).decode()
    return f"data:image/png;base64,{b64}"


# ---------------------------------------------------------------------------
# _media_bytes
# ---------------------------------------------------------------------------


def test_media_bytes_missing_dir():
    """media_bytes returns 0 when the tree directory doesn't exist."""
    assert _media_bytes("nonexistent-tree-id-xyz") == 0


def test_media_bytes_sums_files(tmp_path, monkeypatch):
    """media_bytes sums file sizes under the tree directory."""
    # media_root is a computed property (DATA_PATH/media) — patch DATA_PATH.
    monkeypatch.setattr(settings, "DATA_PATH", tmp_path)
    workspace_id = "test-tree-001"
    _write_fake_media(workspace_id, "a.webp", b"hello")
    _write_fake_media(workspace_id, "b.webp", b"world!")
    assert _media_bytes(workspace_id) == 11  # 5 + 6


def test_media_bytes_zero_after_delete(tmp_path, monkeypatch):
    """media_bytes returns 0 after delete_workspace_media removes the directory."""
    monkeypatch.setattr(settings, "DATA_PATH", tmp_path)
    workspace_id = "test-tree-002"
    _write_fake_media(workspace_id, "photo.webp", b"data")
    assert _media_bytes(workspace_id) > 0
    delete_workspace_media(workspace_id)
    assert _media_bytes(workspace_id) == 0


def test_media_bytes_excludes_trashed_files(tmp_path, monkeypatch):
    """Trashed media (moved into .trash/ by trash_media) frees quota instantly."""
    monkeypatch.setattr(settings, "DATA_PATH", tmp_path)
    workspace_id = "test-tree-003"
    _write_fake_media(workspace_id, "photo.webp", b"hello world")
    assert _media_bytes(workspace_id) == len(b"hello world")

    trash_media(f"{MEDIA_URL_PREFIX}/{workspace_id}/photo.webp")

    assert _media_bytes(workspace_id) == 0


# ---------------------------------------------------------------------------
# _tree_model_bytes / compute_usage
# ---------------------------------------------------------------------------


def test_tree_bytes_grows_with_member(db: Session):
    owner = make_user(db, "storage-owner")
    tree = make_tree(db, owner, "StorageTree")

    before = _tree_model_bytes(db, tree.id)
    add_member(db, tree, "m1", first_name="Alice", last_name="Smith")
    after = _tree_model_bytes(db, tree.id)
    assert after > before


def _row_bytes(row) -> int:
    values = (getattr(row, column.key) for column in inspect(type(row)).columns)
    return sum(len(str(value).encode()) for value in values if value is not None)


def test_tree_bytes_include_every_batch_and_only_the_requested_workspace(db, tree, owner):
    from app.models import Member

    other = make_tree(db, owner, "Other")
    add_member(db, other, "unrelated", first_name="Elsewhere")
    members = [
        Member(id=f"member-{i}", workspace_id=tree.id, first_name="Éva")
        for i in range(600)
    ]
    db.add_all(members)
    db.commit()

    # The database adds the bytes up; compare with doing it row by row. Reload
    # first so column defaults (e.g. float positions) have their persisted types.
    db.expunge_all()
    rows = db.query(Member).filter_by(workspace_id=tree.id).all()
    expected = sum(_row_bytes(row) for row in rows)
    db.expunge_all()
    assert _tree_model_bytes(db, tree.id) == expected


def test_tree_bytes_shrinks_after_delete(db: Session):
    owner = make_user(db, "storage-owner2")
    tree = make_tree(db, owner, "StorageTree2")
    from app.models import Member

    add_member(db, tree, "m2", first_name="Bob", last_name="Jones")
    before = _tree_model_bytes(db, tree.id)
    member = db.get(Member, "m2")
    db.delete(member)
    db.commit()
    after = _tree_model_bytes(db, tree.id)
    assert after < before


def test_compute_usage_shape(db: Session):
    owner = make_user(db, "usage-owner")
    tree = make_tree(db, owner, "UsageTree")
    usage = compute_usage(db, tree.id)
    assert set(usage.keys()) == {"tree_bytes", "media_bytes", "total_bytes"}
    assert usage["total_bytes"] == usage["tree_bytes"] + usage["media_bytes"]


def test_compute_owner_usage_combines_all_owned_trees(db: Session):
    owner = make_user(db, "aggregate-owner")
    first_tree = make_tree(db, owner, "First tree")
    second_tree = make_tree(db, owner, "Second tree")
    add_member(db, first_tree, "aggregate-member-1", first_name="Alice")
    add_member(db, second_tree, "aggregate-member-2", first_name="Bob")
    db.flush()

    owner_usage = compute_owner_usage(db, owner.id)
    first_usage = compute_usage(db, first_tree.id)
    second_usage = compute_usage(db, second_tree.id)

    assert owner_usage["tree_bytes"] == (
        first_usage["tree_bytes"] + second_usage["tree_bytes"]
    )
    assert owner_usage["media_bytes"] == (
        first_usage["media_bytes"] + second_usage["media_bytes"]
    )
    assert owner_usage["total_bytes"] == (
        first_usage["total_bytes"] + second_usage["total_bytes"]
    )


# ---------------------------------------------------------------------------
# GET /workspaces/{workspace_id}/storage endpoint
# ---------------------------------------------------------------------------


def test_storage_endpoint_shape(client: TestClient, db: Session):
    owner = make_user(db, "ep-owner")
    tree = make_tree(db, owner, "EndpointTree")
    resp = client.get(f"{API}/workspaces/{tree.id}/storage", headers=auth(owner))
    assert resp.status_code == 200
    data = resp.json()
    assert "tree_bytes" in data
    assert "media_bytes" in data
    assert "total_bytes" in data
    assert "tree_quota_bytes" in data
    assert "media_quota_bytes" in data
    # The total is reported as a plain sum, not a quota.
    assert "total_quota_bytes" not in data


def test_storage_endpoint_unlimited_when_no_quota(client: TestClient, db: Session):
    """All quota fields are None (unlimited) when no per-user or instance quota set."""
    owner = make_user(db, "ep-owner2")
    tree = make_tree(db, owner, "EndpointTree2")
    resp = client.get(f"{API}/workspaces/{tree.id}/storage", headers=auth(owner))
    assert resp.status_code == 200
    data = resp.json()
    assert data["tree_quota_bytes"] is None
    assert data["media_quota_bytes"] is None


def test_storage_endpoint_requires_auth(client: TestClient, db: Session):
    owner = make_user(db, "ep-owner3")
    tree = make_tree(db, owner, "EndpointTree3")
    resp = client.get(f"{API}/workspaces/{tree.id}/storage")
    assert resp.status_code in (401, 403)


def test_storage_endpoint_shows_quota_when_set(client: TestClient, db: Session):
    owner = make_user(db, "ep-owner4")
    owner.media_quota_bytes = 1024 * 1024  # 1 MB
    db.commit()
    tree = make_tree(db, owner, "EndpointTree4")
    resp = client.get(f"{API}/workspaces/{tree.id}/storage", headers=auth(owner))
    assert resp.status_code == 200
    data = resp.json()
    assert data["media_quota_bytes"] == 1024 * 1024
    assert data["tree_quota_bytes"] is None  # not set


def test_storage_endpoint_reports_owner_aggregate(client: TestClient, db: Session):
    owner = make_user(db, "aggregate-endpoint-owner")
    first_tree = make_tree(db, owner, "First tree")
    second_tree = make_tree(db, owner, "Second tree")
    add_member(db, first_tree, "aggregate-endpoint-member", first_name="Alice")
    db.flush()

    expected_usage = compute_owner_usage(db, owner.id)
    resp = client.get(f"{API}/workspaces/{second_tree.id}/storage", headers=auth(owner))

    assert resp.status_code == 200
    assert resp.json()["tree_bytes"] == expected_usage["tree_bytes"]
    assert resp.json()["media_bytes"] == expected_usage["media_bytes"]
    assert resp.json()["total_bytes"] == expected_usage["total_bytes"]


# ---------------------------------------------------------------------------
# Quota enforcement
# ---------------------------------------------------------------------------


def test_check_media_quota_passes_when_unlimited(db: Session):
    """No exception when quotas are all unlimited (None)."""
    owner = make_user(db, "quota-owner")
    tree = make_tree(db, owner, "QuotaTree")
    # Should not raise
    check_media_quota(db, tree, 999_999_999)


def test_check_media_quota_raises_when_exceeded(db: Session):
    owner = make_user(db, "quota-owner2")
    owner.media_quota_bytes = 100  # 100 bytes
    db.commit()
    tree = make_tree(db, owner, "QuotaTree2")
    with pytest.raises(QuotaExceeded) as exc_info:
        check_media_quota(db, tree, 200)
    assert exc_info.value.bucket == "media"
    assert str(exc_info.value) == "quota_exceeded_media"


def test_check_workspace_quota_raises_when_exceeded(db: Session):
    owner = make_user(db, "quota-owner3")
    owner.tree_quota_bytes = 50
    db.commit()
    tree = make_tree(db, owner, "QuotaTree3")
    with pytest.raises(QuotaExceeded) as exc_info:
        check_workspace_quota(db, tree, 200)
    assert exc_info.value.bucket == "tree"


def test_check_workspace_quota_counts_usage_in_other_owned_trees(db: Session):
    owner = make_user(db, "aggregate-tree-quota-owner")
    first_tree = make_tree(db, owner, "First tree")
    second_tree = make_tree(db, owner, "Second tree")
    add_member(db, first_tree, "aggregate-tree-member", first_name="A" * 500)
    db.flush()
    owner.tree_quota_bytes = compute_usage(db, first_tree.id)["tree_bytes"]
    db.commit()

    with pytest.raises(QuotaExceeded) as exc_info:
        check_workspace_quota(db, second_tree, 1)

    assert exc_info.value.bucket == "tree"


def test_check_media_quota_counts_usage_in_other_owned_trees(
    db: Session, tmp_path, monkeypatch
):
    owner = make_user(db, "aggregate-media-quota-owner")
    owner.media_quota_bytes = 100
    db.commit()
    first_tree = make_tree(db, owner, "First tree")
    second_tree = make_tree(db, owner, "Second tree")
    monkeypatch.setattr(settings, "DATA_PATH", tmp_path)
    _write_fake_media(first_tree.id, "photo.webp", b"x" * 100)

    with pytest.raises(QuotaExceeded) as exc_info:
        check_media_quota(db, second_tree, 1)

    assert exc_info.value.bucket == "media"


def test_quota_zero_means_unlimited(db: Session):
    """A per-user quota of 0 means unlimited (not 'deny everything')."""
    owner = make_user(db, "quota-zero-owner")
    owner.media_quota_bytes = 0  # explicit 0 = unlimited
    db.commit()
    tree = make_tree(db, owner, "QuotaZeroTree")
    # Should not raise
    check_media_quota(db, tree, 999_999_999)


def test_check_full_usage_quota_raises_when_already_over(db: Session):
    """Bulk-operation check (used by import) rejects an already-over-quota tree."""
    owner = make_user(db, "full-usage-owner")
    owner.tree_quota_bytes = 50  # 50 bytes — a single member blows past it
    db.commit()
    tree = make_tree(db, owner, "FullUsageTree")
    add_member(db, tree, "fm1", first_name="A" * 500)
    db.flush()
    with pytest.raises(QuotaExceeded) as exc_info:
        check_full_usage_quota(db, tree)
    assert exc_info.value.bucket == "tree"


def test_check_full_usage_quota_counts_all_owned_trees(db: Session):
    owner = make_user(db, "aggregate-full-usage-owner")
    first_tree = make_tree(db, owner, "First tree")
    second_tree = make_tree(db, owner, "Second tree")
    add_member(db, first_tree, "aggregate-full-member-1", first_name="A" * 500)
    db.flush()
    owner.tree_quota_bytes = compute_usage(db, first_tree.id)["tree_bytes"]
    db.commit()
    add_member(db, second_tree, "aggregate-full-member-2", first_name="Bob")
    db.flush()

    with pytest.raises(QuotaExceeded) as exc_info:
        check_full_usage_quota(db, second_tree)

    assert exc_info.value.bucket == "tree"


def test_check_full_usage_quota_passes_when_unlimited(db: Session):
    """Bulk-operation check is a no-op when the owner has no quota set."""
    owner = make_user(db, "full-usage-owner2")
    tree = make_tree(db, owner, "FullUsageTree2")
    add_member(db, tree, "fm2", first_name="A" * 500)
    db.flush()
    # Should not raise (all quotas unlimited)
    check_full_usage_quota(db, tree)


def test_media_warning_counts_usage_in_other_owned_trees(
    db: Session, tmp_path, monkeypatch
):
    owner = make_user(db, "aggregate-warning-owner")
    owner.media_quota_bytes = 100
    db.commit()
    first_tree = make_tree(db, owner, "First tree")
    second_tree = make_tree(db, owner, "Second tree")
    monkeypatch.setattr(settings, "DATA_PATH", tmp_path)
    _write_fake_media(first_tree.id, "photo.webp", b"x" * 90)

    warning = media_warning(db, second_tree)

    assert warning == {
        "workspace_id": second_tree.id,
        "used_bytes": 90,
        "quota_bytes": 100,
    }


# ---------------------------------------------------------------------------
# HTTP 413 enforcement via routes
# ---------------------------------------------------------------------------


def test_create_member_tree_quota_exceeded(client: TestClient, db: Session):
    """Creating a member when tree quota is too small returns 413 with machine code."""
    from uuid import uuid4

    owner = make_user(db, "quota-route-owner", password="secret")
    owner.tree_quota_bytes = 1  # essentially 0 effective (will be exceeded immediately)
    db.commit()
    tree = make_tree(db, owner, "SmallTree")
    resp = client.post(
        f"{API}/workspaces/{tree.id}/members",
        json={"id": str(uuid4()), "firstName": "Alice"},
        headers=auth(owner),
    )
    assert resp.status_code == 413
    assert resp.json()["detail"] == "quota_exceeded_tree"


def _over_quota_tree(db: Session, tmp_path, monkeypatch, **quota):
    """A tree whose owner is over quota, with one image already stored."""
    monkeypatch.setattr(settings, "DATA_PATH", tmp_path)
    owner = make_user(db, "alice")
    tree = make_tree(db, owner)
    path = _tree_media_dir(tree.id) / "portrait.webp"
    path.write_bytes(b"existing portrait")
    for key, value in quota.items():
        setattr(owner, key, value)
    db.commit()
    return owner, tree, path, f"{MEDIA_URL_PREFIX}/{tree.id}/portrait.webp"


def test_resending_a_portrait_over_quota_saves_and_keeps_the_file(
    client: TestClient, db: Session, tmp_path, monkeypatch
):
    owner, tree, path, url = _over_quota_tree(
        db, tmp_path, monkeypatch, media_quota_bytes=1
    )
    add_member(db, tree, "m1", first_name="Ada", image_data=url)
    resp = client.patch(
        f"{API}/workspaces/{tree.id}/members/m1",
        headers=auth(owner),
        json={"first_name": "Augusta", "image_data": url},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["imageData"] == url
    assert path.read_bytes() == b"existing portrait"


@pytest.mark.parametrize("quota", ["media_quota_bytes", "tree_quota_bytes"])
def test_creating_a_member_with_an_existing_image_over_quota_keeps_the_file(
    client: TestClient, db: Session, tmp_path, monkeypatch, quota
):
    owner, tree, path, url = _over_quota_tree(db, tmp_path, monkeypatch, **{quota: 1})
    resp = client.post(
        f"{API}/workspaces/{tree.id}/members",
        headers=auth(owner),
        json={"id": "m1", "first_name": "Ada", "image_data": url},
    )
    # A reused image adds no media bytes; the member row itself still counts.
    assert resp.status_code == (201 if quota == "media_quota_bytes" else 413)
    assert path.read_bytes() == b"existing portrait"


def test_a_new_portrait_over_quota_is_rejected_and_cleaned_up(
    client: TestClient, db: Session, tmp_path, monkeypatch
):
    owner, tree, path, url = _over_quota_tree(
        db, tmp_path, monkeypatch, media_quota_bytes=1
    )
    add_member(db, tree, "m1", first_name="Ada", image_data=url)
    buffer = io.BytesIO()
    Image.new("RGB", (2, 2)).save(buffer, "PNG")
    data_url = f"data:image/png;base64,{base64.b64encode(buffer.getvalue()).decode()}"
    resp = client.patch(
        f"{API}/workspaces/{tree.id}/members/m1",
        headers=auth(owner),
        json={"image_data": data_url},
    )
    assert resp.status_code == 413
    assert [p.name for p in path.parent.iterdir() if p.is_file()] == ["portrait.webp"]


def test_create_event_tree_quota_exceeded(client: TestClient, db: Session):
    from uuid import uuid4

    from app.db.base import utcnow_iso

    owner = make_user(db, "quota-event-owner", password="secret")
    owner.tree_quota_bytes = 1
    db.commit()
    tree = make_tree(db, owner, "EventTree")
    resp = client.post(
        f"{API}/workspaces/{tree.id}/events",
        json={
            "id": str(uuid4()),
            "event_type": "birth",
            "date": "2000-01-01",
            "created_at": utcnow_iso(),
            "member_ids": [],
        },
        headers=auth(owner),
    )
    assert resp.status_code == 413
    assert resp.json()["detail"] == "quota_exceeded_tree"


def test_owner_quotas_returns_none_by_default(db: Session):
    """owner_quotas returns None for all buckets when no quotas are set."""
    owner = make_user(db, "owner-quota-none")
    tree = make_tree(db, owner, "NoneQuotaTree")
    q = owner_quotas(db, tree)
    assert q["tree_quota_bytes"] is None
    assert q["media_quota_bytes"] is None


def test_owner_quotas_editor_uses_owner_quota(db: Session):
    """Quota is enforced based on the tree OWNER, not the acting editor."""
    from tests.conftest import share

    owner = make_user(db, "quota-owner-5")
    owner.tree_quota_bytes = 100
    db.commit()
    editor = make_user(db, "quota-editor-5")
    tree = make_tree(db, owner, "SharedTree")
    share(db, tree, editor, "editor")

    # owner_quotas reads from owner regardless of who's acting
    q = owner_quotas(db, tree)
    assert q["tree_quota_bytes"] == 100


# ---------------------------------------------------------------------------
# Storage consistent after cascade delete
# ---------------------------------------------------------------------------


def test_usage_recomputes_after_tree_delete(db: Session):
    """compute_usage on a deleted tree returns zeros (no rows, no media dir)."""
    owner = make_user(db, "cascade-owner")
    tree = make_tree(db, owner, "CascadeTree")
    add_member(db, tree, "cm1", first_name="Test")
    from app.models import Workspace as TreeModel

    usage_before = compute_usage(db, tree.id)
    assert usage_before["tree_bytes"] > 0

    workspace_id = tree.id
    db.delete(db.get(TreeModel, workspace_id))
    db.commit()
    delete_workspace_media(workspace_id)

    usage_after = compute_usage(db, workspace_id)
    assert usage_after["tree_bytes"] == 0
    assert usage_after["media_bytes"] == 0


def test_media_only_quota_skips_structured_rows(db, tree, owner, monkeypatch):
    from app.services.media import storage_usage

    owner.media_quota_bytes = 1024
    owner.tree_quota_bytes = 0
    monkeypatch.setattr(
        storage_usage,
        "_tree_model_bytes_for_tree_ids",
        lambda *_: pytest.fail("Media checks must not scan structured rows"),
    )
    check_media_quota(db, tree, 1)
    assert media_warning(db, tree) is None
    check_full_usage_quota(db, tree)


def test_tree_only_quota_skips_filesystem(db, tree, owner, monkeypatch):
    from app.services.media import storage_usage

    owner.media_quota_bytes = 0
    owner.tree_quota_bytes = 1024
    monkeypatch.setattr(
        storage_usage,
        "_media_bytes",
        lambda *_: pytest.fail("Tree checks must not walk the media directory"),
    )
    check_workspace_quota(db, tree, 1)
    check_full_usage_quota(db, tree)
