"""Unfriend/block revokes shared tree access with realtime + inbox notice.

Issues #813/#814: ``revoke_shared_memberships`` used to silently delete the
membership rows, so the revoked user's open session never learned about it.
The routes now mirror the explicit unshare route: a ``workspace.access_changed``
SSE event reaching the revoked user, a "share removed" activity log entry
(broadcast via ``activity.entry_added``), plus a durable ``tree_unshared``
notification.
"""

from unittest.mock import patch

import pytest
from sqlalchemy import select

from app.models import (
    ActivityLog,
    Notification,
    Section,
    WorkspaceMembership,
    WorkspaceSectionGrant,
)
from tests.conftest import API, auth, befriend, make_tree, make_user, share


def _access_changed_calls(m) -> list[tuple[set[str], dict]]:
    return [
        (set(call.args[0]), call.args[2])
        for call in m.call_args_list
        if call.args[1] == "workspace.access_changed"
    ]


def _entry_added_calls(m) -> list[dict]:
    return [
        call.args[2]
        for call in m.call_args_list
        if call.args[1] == "activity.entry_added"
    ]


def _unshared_notifications(db, user_id: str) -> list[Notification]:
    return list(
        db.scalars(
            select(Notification).where(
                Notification.user_id == user_id,
                Notification.type == "tree_unshared",
            )
        ).all()
    )


def _share_deletions(db, workspace_id: str) -> list[ActivityLog]:
    return list(
        db.scalars(
            select(ActivityLog).where(
                ActivityLog.workspace_id == workspace_id,
                ActivityLog.target_type == "share",
                ActivityLog.action == "delete",
            )
        ).all()
    )


def test_unfriend_emits_access_changed_and_notification(client, db):
    alice = make_user(db, "alice")
    bob = make_user(db, "bob")
    befriend(db, alice, bob)
    tree = make_tree(db, alice)
    share(db, tree, bob)

    with patch("app.services.event_bus.event_bus.publish") as m:
        res = client.delete(f"{API}/friends/{bob.id}", headers=auth(alice))

    assert res.status_code == 204
    # Membership is gone.
    assert db.get(WorkspaceMembership, (tree.id, bob.id)) is None
    # SSE event reaches the revoked user (audience no longer includes them,
    # so they must come through extra_user_ids).
    calls = _access_changed_calls(m)
    assert len(calls) == 1
    audience, data = calls[0]
    assert data == {"workspace_id": tree.id}
    assert {alice.id, bob.id} <= audience
    # Durable inbox notification for the revoked user.
    entries = _unshared_notifications(db, bob.id)
    assert len(entries) == 1
    # Audit trail entry, same as the explicit unshare route, plus the event
    # that tells anyone viewing the tree's activity feed to refresh.
    logged = _share_deletions(db, tree.id)
    assert len(logged) == 1
    assert logged[0].actor_id == alice.id
    assert logged[0].target_id == bob.id
    assert _entry_added_calls(m) == [{"workspace_id": tree.id}]


def test_unfriend_revokes_both_directions(client, db):
    """Each user loses the workspaces the other one owns and shared with them."""
    alice = make_user(db, "alice")
    bob = make_user(db, "bob")
    befriend(db, alice, bob)
    alices_tree = make_tree(db, alice, name="Alice's tree")
    bobs_tree = make_tree(db, bob, name="Bob's tree")
    share(db, alices_tree, bob)
    share(db, bobs_tree, alice)

    with patch("app.services.event_bus.event_bus.publish") as m:
        res = client.delete(f"{API}/friends/{bob.id}", headers=auth(alice))

    assert res.status_code == 204
    assert db.get(WorkspaceMembership, (alices_tree.id, bob.id)) is None
    assert db.get(WorkspaceMembership, (bobs_tree.id, alice.id)) is None

    calls = _access_changed_calls(m)
    assert len(calls) == 2
    by_tree = {data["workspace_id"]: audience for audience, data in calls}
    assert bob.id in by_tree[alices_tree.id]
    assert alice.id in by_tree[bobs_tree.id]

    assert len(_unshared_notifications(db, bob.id)) == 1
    assert len(_unshared_notifications(db, alice.id)) == 1

    # Alice initiated the unfriend, so she's logged as the actor on both
    # workspaces — even bob's, which she doesn't own — since she's still the one
    # who caused the loss of access there.
    assert _share_deletions(db, alices_tree.id)[0].actor_id == alice.id
    assert _share_deletions(db, bobs_tree.id)[0].actor_id == alice.id


def test_cancel_pending_request_emits_nothing(client, db):
    alice = make_user(db, "alice")
    bob = make_user(db, "bob")
    befriend(db, alice, bob, status="pending")

    with patch("app.services.event_bus.event_bus.publish") as m:
        res = client.delete(f"{API}/friends/{bob.id}", headers=auth(alice))

    assert res.status_code == 204
    assert _access_changed_calls(m) == []
    assert _unshared_notifications(db, bob.id) == []
    assert _entry_added_calls(m) == []


def test_block_emits_access_changed_and_notification(client, db):
    alice = make_user(db, "alice")
    bob = make_user(db, "bob")
    befriend(db, alice, bob)
    tree = make_tree(db, alice)
    share(db, tree, bob)

    with patch("app.services.event_bus.event_bus.publish") as m:
        res = client.post(f"{API}/friends/{bob.id}/block", headers=auth(alice))

    assert res.status_code == 204
    assert db.get(WorkspaceMembership, (tree.id, bob.id)) is None
    calls = _access_changed_calls(m)
    assert len(calls) == 1
    audience, data = calls[0]
    assert data == {"workspace_id": tree.id}
    assert bob.id in audience
    assert len(_unshared_notifications(db, bob.id)) == 1
    logged = _share_deletions(db, tree.id)
    assert len(logged) == 1
    assert logged[0].actor_id == alice.id
    assert logged[0].target_id == bob.id


def _grant_section(db, tree, user, name: str) -> None:
    section = Section(
        workspace_id=tree.id, name=name, name_normalized=name.lower(), position=0
    )
    db.add(section)
    db.flush()
    db.add(
        WorkspaceSectionGrant(
            workspace_id=tree.id, section_id=section.id, user_id=user.id, role="editor"
        )
    )
    db.commit()


@pytest.mark.parametrize("path", ["", "/block"])
def test_unfriend_and_block_revoke_section_grants_in_both_directions(client, db, path):
    alice = make_user(db, "alice")
    bob = make_user(db, "bob")
    carol = make_user(db, "carol")
    befriend(db, alice, bob)
    hers = make_tree(db, alice, "Hers")
    his = make_tree(db, bob, "His")
    # Several grants on one tree still mean one entry and one notice.
    share(db, hers, bob)
    _grant_section(db, hers, bob, "North")
    _grant_section(db, hers, bob, "South")
    _grant_section(db, his, alice, "East")
    # Someone else's grant, and one on a tree neither of them owns, stay.
    _grant_section(db, hers, carol, "West")
    others = make_tree(db, carol, "Others")
    _grant_section(db, others, bob, "Core")

    method = client.post if path else client.delete
    with patch("app.services.event_bus.event_bus.publish") as publish:
        res = method(f"{API}/friends/{bob.id}{path}", headers=auth(alice))
    assert res.status_code == 204, res.text

    left = {
        (grant.workspace_id, grant.user_id)
        for grant in db.scalars(select(WorkspaceSectionGrant))
    }
    assert left == {(hers.id, carol.id), (others.id, bob.id)}
    assert db.scalars(select(WorkspaceMembership)).all() == []
    assert client.get(f"{API}/workspaces/{hers.id}", headers=auth(bob)).status_code == 403
    for tree, user in ((hers, bob), (his, alice)):
        entries = _share_deletions(db, tree.id)
        assert [entry.target_id for entry in entries] == [user.id]
        assert len(_unshared_notifications(db, user.id)) == 1
        reached = [
            audience
            for audience, data in _access_changed_calls(publish)
            if data == {"workspace_id": tree.id}
        ]
        assert len(reached) == 1 and user.id in reached[0]
