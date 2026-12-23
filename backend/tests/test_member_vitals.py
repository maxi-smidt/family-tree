"""Focused unit tests for the vital-event mirror helper (see
app.services.members.member_vitals), used by both the single-member update
workflow and member merge (#893)."""

import json

import pytest

from app.models import (
    ActivityLog,
    Event,
    EventMemberLink,
    Section,
    SectionMember,
    WorkspaceMembership,
    WorkspaceSectionGrant,
)
from app.services.members.member_vitals import event_updates_allowed, sync_vital_event
from app.services.workspaces.visibility import resolve_access_context
from tests.conftest import API, add_member, auth, make_tree, make_user, share


def _birth_event(db, tree, member):
    return (
        db.query(Event)
        .join(EventMemberLink)
        .filter(
            Event.workspace_id == tree.id,
            Event.event_type == "birth",
            EventMemberLink.member_id == member.id,
        )
        .one_or_none()
    )


def _sync(db, tree, member, user, date, location, previous=(None, None)):
    """Sync a birth change from ``previous`` (date, place) to the new values."""
    sync_vital_event(
        db,
        tree,
        member,
        "birth",
        date,
        location,
        user=user,
        context=resolve_access_context(db, tree, user),
        previous_date=previous[0],
        previous_location=previous[1],
    )


def test_sync_vital_event_creates_event_when_a_date_is_set(db):
    user = make_user(db, "alice")
    tree = make_tree(db, user)
    member = add_member(db, tree, "m1", first_name="Ada")
    _sync(db, tree, member, user, "1990", "London")
    db.commit()
    event = _birth_event(db, tree, member)
    assert event is not None
    assert event.date == "1990"
    assert event.location == "London"


def test_sync_vital_event_preserves_user_authored_location(db):
    user = make_user(db, "alice")
    tree = make_tree(db, user)
    member = add_member(db, tree, "m1", first_name="Ada")
    _sync(db, tree, member, user, "1990", "London")
    db.commit()
    event = _birth_event(db, tree, member)
    event.location = "Paris"  # user edits the mirrored event directly
    db.commit()

    _sync(db, tree, member, user, "1991", "Berlin", previous=("1990", "London"))
    db.commit()
    event = _birth_event(db, tree, member)
    assert event.date == "1991"
    assert event.location == "Paris"  # not overwritten (#769)


def test_sync_vital_event_deletes_event_when_date_cleared(db):
    user = make_user(db, "alice")
    tree = make_tree(db, user)
    member = add_member(db, tree, "m1", first_name="Ada")
    _sync(db, tree, member, user, "1990", "London")
    db.commit()

    _sync(db, tree, member, user, None, None, previous=("1990", "London"))
    db.commit()
    assert _birth_event(db, tree, member) is None


def test_event_updates_allowed_false_when_editor_is_restricted(db):
    owner = make_user(db, "alice")
    editor = make_user(db, "bob")
    tree = make_tree(db, owner)
    db.add(
        WorkspaceMembership(
            workspace_id=tree.id,
            user_id=editor.id,
            role="editor",
            restrictions=["events"],
        )
    )
    db.commit()
    assert event_updates_allowed(resolve_access_context(db, tree, editor)) is False


def test_event_updates_allowed_true_by_default(db):
    user = make_user(db, "alice")
    tree = make_tree(db, user)
    assert event_updates_allowed(resolve_access_context(db, tree, user)) is True


# ---------------------------------------------------------------------------
# Shared events, permissions and undo, through the real save and merge routes
# ---------------------------------------------------------------------------


def _add_event(db, tree, event_id, date, member_ids, event_type="birth", **fields):
    db.add(
        Event(
            id=event_id,
            workspace_id=tree.id,
            event_type=event_type,
            date=date,
            created_at="2024-01-01T00:00:00Z",
            **fields,
        )
    )
    db.flush()
    for member_id in member_ids:
        db.add(EventMemberLink(event_id=event_id, member_id=member_id))
    db.commit()


def _patch(client, tree, member_id, user, **body):
    res = client.patch(
        f"{API}/workspaces/{tree.id}/members/{member_id}", headers=auth(user), json=body
    )
    assert res.status_code == 200, res.text


def _events(db, tree):
    """Every event as ``{id: (date, linked member ids)}``."""
    db.expire_all()
    return {
        event.id: (
            event.date,
            {
                link.member_id
                for link in db.query(EventMemberLink).filter_by(event_id=event.id)
            },
        )
        for event in db.query(Event).filter_by(workspace_id=tree.id)
    }


def _family(db):
    """A mother and child whose shared birth event is about the child."""
    user = make_user(db, "alice")
    tree = make_tree(db, user)
    add_member(db, tree, "mother", date_of_birth="1900", birthplace="Graz")
    add_member(db, tree, "child", date_of_birth="1925")
    _add_event(db, tree, "child-birth", "1925", ["mother", "child"])
    return user, tree


CHILD_BIRTH = ("1925", {"mother", "child"})


def test_changing_a_mothers_birth_date_leaves_her_childs_birth_alone(client, db):
    user, tree = _family(db)
    _patch(client, tree, "mother", user, dateOfBirth="1901")
    events = _events(db, tree)
    assert events.pop("child-birth") == CHILD_BIRTH
    assert list(events.values()) == [("1901", {"mother"})]


def test_clearing_a_mothers_birth_date_leaves_her_childs_birth_alone(client, db):
    user, tree = _family(db)
    _patch(client, tree, "mother", user, dateOfBirth=None, birthplace=None)
    assert _events(db, tree) == {"child-birth": CHILD_BIRTH}


def test_unchanged_dates_and_places_leave_events_alone(client, db):
    """An autosave that resends every field must not touch any event, not even
    one whose date was edited on the timeline."""
    user, tree = _family(db)
    _add_event(db, tree, "own", "around 1899", ["mother"])
    _patch(
        client,
        tree,
        "mother",
        user,
        lastName="New",
        dateOfBirth="1900",
        birthplace="Graz",
        dateOfDeath=None,
        cemetery=None,
    )
    assert _events(db, tree) == {
        "child-birth": CHILD_BIRTH,
        "own": ("around 1899", {"mother"}),
    }


def test_changing_only_the_place_of_an_undated_person_keeps_their_event(client, db):
    user = make_user(db, "alice")
    tree = make_tree(db, user)
    add_member(db, tree, "m1")
    _add_event(db, tree, "own", "1899", ["m1"])
    _patch(client, tree, "m1", user, birthplace="Graz")
    assert _events(db, tree) == {"own": ("1899", {"m1"})}


def test_shared_event_follows_the_person_whose_date_it_carries(client, db):
    user, tree = _family(db)
    _patch(client, tree, "child", user, dateOfBirth="1926")
    assert _events(db, tree) == {"child-birth": ("1926", {"mother", "child"})}


def test_shared_event_is_never_deleted_when_the_date_is_cleared(client, db):
    user, tree = _family(db)
    _patch(client, tree, "child", user, dateOfBirth=None)
    assert _events(db, tree) == {"child-birth": CHILD_BIRTH}


def test_twins_shared_birth_is_ambiguous_and_stays(client, db):
    user = make_user(db, "alice")
    tree = make_tree(db, user)
    add_member(db, tree, "a", date_of_birth="1925")
    add_member(db, tree, "b", date_of_birth="1925")
    _add_event(db, tree, "twins", "1925", ["a", "b"])
    _patch(client, tree, "a", user, dateOfBirth="1926")
    events = _events(db, tree)
    assert events.pop("twins") == ("1925", {"a", "b"})
    assert list(events.values()) == [("1926", {"a"})]


def test_own_event_deleted_with_the_date_can_be_undone(client, db):
    user = make_user(db, "alice")
    tree = make_tree(db, user)
    add_member(db, tree, "m1", date_of_birth="1900")
    _add_event(db, tree, "own", "1900", ["m1"], description="Certificate details")
    _patch(client, tree, "m1", user, dateOfBirth=None)
    assert _events(db, tree) == {}

    entry = db.query(ActivityLog).filter_by(action="delete", target_type="event").one()
    assert json.loads(entry.details)["snapshot"]["event"]["id"] == "own"
    undone = client.post(
        f"{API}/workspaces/{tree.id}/activity/{entry.id}/undo", headers=auth(user)
    )
    assert undone.status_code == 200, undone.text
    assert _events(db, tree) == {"own": ("1900", {"m1"})}
    assert db.get(Event, "own").description == "Certificate details"


@pytest.mark.parametrize("level", ["view", "hidden"])
@pytest.mark.parametrize("scope", ["workspace", "section"])
@pytest.mark.parametrize("date", ["1901", None])
def test_editor_without_events_edit_level_saves_but_leaves_events_alone(
    client, db, level, scope, date
):
    owner = make_user(db, "alice")
    editor = make_user(db, "bob")
    tree = make_tree(db, owner)
    add_member(db, tree, "m1", date_of_birth="1900")
    _add_event(db, tree, "own", "1900", ["m1"])
    fields = (
        {"restrictions": ["events"]} if level == "hidden" else {"read_only": ["events"]}
    )
    if scope == "workspace":
        share(db, tree, editor)
        membership = db.get(WorkspaceMembership, (tree.id, editor.id))
        for key, value in fields.items():
            setattr(membership, key, value)
    else:
        section = Section(workspace_id=tree.id, name="Branch")
        db.add(section)
        db.flush()
        db.add(SectionMember(section_id=section.id, member_id="m1"))
        db.add(
            WorkspaceSectionGrant(
                workspace_id=tree.id,
                section_id=section.id,
                user_id=editor.id,
                role="editor",
                **fields,
            )
        )
    db.commit()

    _patch(client, tree, "m1", editor, dateOfBirth=date, lastName="After")
    assert _events(db, tree) == {"own": ("1900", {"m1"})}


def _merge(client, tree, user, keep, remove, fields=None):
    res = client.post(
        f"{API}/workspaces/{tree.id}/members/merge",
        json={"keep_id": keep, "remove_id": remove, "fields": fields or {}},
        headers=auth(user),
    )
    assert res.status_code == 200, res.text


def test_merge_keeps_births_of_children(client, db):
    """Only the pair's own duplicate goes, undoably; the events of children
    both records are linked to stay."""
    user, tree = _family(db)
    add_member(db, tree, "duplicate", date_of_birth="1902")
    add_member(db, tree, "child2", date_of_birth="1927")
    _add_event(db, tree, "a-child2-birth", "1927", ["duplicate", "child2"])
    _add_event(db, tree, "own", "1900", ["mother"])
    _add_event(db, tree, "z-own", "1902", ["duplicate"])

    preview = client.get(
        f"{API}/workspaces/{tree.id}/members/mother/merge-preview",
        params={"other": "duplicate"},
        headers=auth(user),
    )
    assert preview.json()["transfer"]["events"] == 1  # child2's birth

    _merge(client, tree, user, "mother", "duplicate")
    assert _events(db, tree) == {
        "child-birth": CHILD_BIRTH,
        "a-child2-birth": ("1927", {"mother", "child2"}),
        "own": ("1900", {"mother"}),
    }
    entry = db.query(ActivityLog).filter_by(action="delete", target_type="event").one()
    assert entry.target_id == "z-own"


def test_merge_aligns_the_event_taken_over_from_the_removed_record(client, db):
    user = make_user(db, "alice")
    tree = make_tree(db, user)
    add_member(db, tree, "keep", date_of_birth="1920")
    add_member(db, tree, "remove", date_of_birth="1921")
    _add_event(db, tree, "removes-birth", "1921", ["remove"])
    _merge(client, tree, user, "keep", "remove")
    assert _events(db, tree) == {"removes-birth": ("1920", {"keep"})}


def test_merge_without_events_edit_level_leaves_events_alone(client, db):
    owner = make_user(db, "alice")
    editor = make_user(db, "bob")
    tree = make_tree(db, owner)
    add_member(db, tree, "keep", date_of_birth="1920")
    add_member(db, tree, "remove", date_of_birth="1921")
    _add_event(db, tree, "a", "1920", ["keep"])
    _add_event(db, tree, "b", "1921", ["remove"])
    share(db, tree, editor)
    db.get(WorkspaceMembership, (tree.id, editor.id)).read_only = ["events"]
    db.commit()
    _merge(client, tree, editor, "keep", "remove", {"dateOfBirth": "b"})
    assert _events(db, tree) == {"a": ("1920", {"keep"}), "b": ("1921", {"keep"})}
