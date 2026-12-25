"""People with access to only a section get live updates too."""

from unittest.mock import patch

from app.models import Section, WorkspaceSectionGrant
from app.services.event_bus import workspace_audience, workspace_wide_user_ids
from app.services.provenance import scope_audience
from tests.conftest import API, make_user


def _share_section(db, tree, user) -> Section:
    section = Section(workspace_id=tree.id, name=f"Branch of {user.username}")
    db.add(section)
    db.flush()
    db.add(
        WorkspaceSectionGrant(
            workspace_id=tree.id, section_id=section.id, user_id=user.id, role="viewer"
        )
    )
    db.commit()
    return section


def test_section_only_user_receives_content_events(client, db, tree, headers):
    guest = make_user(db, "guest")
    _share_section(db, tree, guest)

    with patch("app.services.event_bus.event_bus.publish") as publish:
        res = client.post(
            f"{API}/workspaces/{tree.id}/events",
            json={
                "id": "e1",
                "event_type": "birth",
                "date": "1900",
                "created_at": "2026-01-01T00:00:00Z",
            },
            headers=headers,
        )
        assert res.status_code == 201, res.text

    audiences = [
        c.args[0]
        for c in publish.call_args_list
        if c.args[1] == "workspace.content_changed"
    ]
    assert audiences and all(guest.id in audience for audience in audiences)


def test_section_access_does_not_widen_who_can_read_another_section(db, tree):
    guest = make_user(db, "guest")
    other = make_user(db, "other")
    own_section = _share_section(db, tree, guest)
    _share_section(db, tree, other)

    assert workspace_audience(db, tree) == {tree.owner_id, guest.id, other.id}
    assert workspace_wide_user_ids(db, tree) == {tree.owner_id}
    assert set(scope_audience(db, tree, own_section.id)) == {tree.owner_id, guest.id}
