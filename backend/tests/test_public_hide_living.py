"""Living people on public links: only "Living", never who they are."""

from datetime import UTC, datetime

import pytest

from app.core.config import settings
from app.models import Relation, SectionMember, Workspace
from app.services.members.living import _latest_year
from app.services.workspaces.public_links import create_section_public_link
from tests.conftest import API, add_member, auth, make_user, share
from tests.test_hidden_areas import make_section

THIS_YEAR = datetime.now(UTC).year
OLD = str(THIS_YEAR - 111)
OLDEST_LIVING = str(THIS_YEAR - 110)


@pytest.fixture()
def base(tree) -> str:
    return f"{API}/workspaces/{tree.id}"


@pytest.fixture()
def link(client, headers, base):
    """Turn the public link on, the way the share dialog does."""
    res = client.patch(f"{base}/public", headers=headers, json={"public_role": "viewer"})
    assert res.status_code == 200
    return res.json()


def relate(db, tree, from_id: str, to_id: str, kind: str = "parent") -> None:
    db.add(
        Relation(
            workspace_id=tree.id,
            from_member_id=from_id,
            to_member_id=to_id,
            relation_type=kind,
        )
    )
    db.commit()


def hidden_ids(client, base, **kwargs) -> set[str]:
    res = client.get(f"{base}/members", **kwargs)
    assert res.status_code == 200, res.text
    return {m["id"] for m in res.json() if m["hidden"]}


def test_a_living_person_keeps_only_their_place_in_the_tree(client, db, tree, base, link):
    add_member(
        db,
        tree,
        "anna",
        gender="F",
        academic_title="Dr.",
        first_name="Anna",
        middle_names="Maria",
        baptismal_name="Annerl",
        last_name="Weber",
        maiden_name="Hofer",
        image_data=f"{settings.API_PREFIX}/media/{tree.id}/anna.jpg",
        date_of_birth="1980-05-01",
        position_x=40,
        position_y=80,
    )
    expected = {
        "id": "anna",
        "gender": None,
        "academicTitle": None,
        "firstName": None,
        "middleNames": None,
        "baptismalName": None,
        "lastName": None,
        "maidenName": None,
        "imageData": None,
        "dateOfBirth": None,
        "dateOfDeath": None,
        "deceased": False,
        "isCollapsed": False,
        "positionX": 40.0,
        "positionY": 80.0,
        "hidden": True,
    }
    assert client.get(f"{base}/members").json() == [expected]
    graph = client.get(f"{base}/members/neighborhood").json()
    assert graph["members"] == [expected]


@pytest.mark.parametrize(
    ("fields", "hidden"),
    [
        ({"date_of_birth": "1990-01-01"}, True),
        ({"date_of_birth": OLDEST_LIVING}, True),
        ({"date_of_birth": OLD}, False),
        ({"date_of_birth": f"BEF {OLD}"}, False),
        ({"date_of_birth": f"about {OLD}"}, False),
        # No upper bound, or one that is recent enough.
        ({"date_of_birth": f"AFT {OLD}"}, True),
        ({"date_of_birth": f"nach {OLD}"}, True),
        ({"date_of_birth": f"BET {OLD} AND 1950"}, True),
        ({"date_of_birth": "unknown"}, True),
        ({}, True),
        ({"date_of_birth": "1990", "deceased": True}, False),
        ({"date_of_birth": "1990", "date_of_death": "2020"}, False),
        ({"date_of_birth": "1990", "date_of_death": " "}, True),
    ],
)
def test_who_counts_as_living(client, db, tree, base, link, fields, hidden):
    add_member(db, tree, "p", first_name="Pat", last_name="Weber", **fields)
    assert hidden_ids(client, base) == ({"p"} if hidden else set())


def test_latest_year_reads_common_date_shapes():
    assert _latest_year("15 JUN 1950") == 1950
    assert _latest_year("15.06.1950") == 1950
    assert _latest_year("1890/1895") == 1895
    assert _latest_year("FROM 1890") is None
    assert _latest_year("> 1890") is None
    assert _latest_year("") is None


def test_undated_ancestors_of_someone_long_gone_are_shown(client, db, tree, base, link):
    """child (old) -> undated -> undated, next to an undated couple with a
    living child and an undated person with nobody at all."""
    add_member(db, tree, "child", first_name="C", last_name="W", date_of_birth="1850")
    add_member(db, tree, "died", first_name="D", last_name="W", date_of_death="1800")
    add_member(db, tree, "young", first_name="Y", last_name="W", date_of_birth="1990")
    for undated in ("parent", "grandparent", "of-died", "of-young", "alone"):
        add_member(db, tree, undated, first_name=undated, last_name="W")
    relate(db, tree, "child", "parent")
    relate(db, tree, "parent", "grandparent")
    relate(db, tree, "died", "of-died")
    relate(db, tree, "young", "of-young")
    # A loop in the data must not hang the request.
    relate(db, tree, "grandparent", "parent")

    assert hidden_ids(client, base) == {"young", "of-young", "alone"}


def test_search_does_not_confirm_a_living_persons_name(client, db, tree, base, link):
    add_member(db, tree, "a", first_name="Anna", last_name="Weber", date_of_birth="1980")
    add_member(db, tree, "b", first_name="Berta", last_name="Weber", deceased=True)

    def found(q: str, limit: int = 20) -> list[str]:
        res = client.get(f"{base}/members/search", params={"q": q, "limit": limit})
        return [m["id"] for m in res.json()]

    assert found("Anna") == []
    assert found("1980") == []
    # The hidden match does not use up the page.
    assert found("Weber", limit=1) == ["b"]


def test_marital_status_of_the_living_is_generic(client, db, tree, base, link):
    add_member(db, tree, "a", first_name="A", last_name="W", date_of_birth="1980")
    add_member(db, tree, "b", first_name="B", last_name="W", deceased=True)
    add_member(db, tree, "c", first_name="C", last_name="W", deceased=True)
    add_member(db, tree, "kid", first_name="K", last_name="W", date_of_birth="2010")
    relate(db, tree, "a", "b", "divorced")
    relate(db, tree, "a", "b", "married")
    relate(db, tree, "b", "c", "divorced")
    relate(db, tree, "kid", "a")
    expected = {
        ("a", "b", "partner"),
        ("b", "c", "divorced"),
        ("kid", "a", "parent"),
    }

    def triples(relations):
        found = [
            (r["from_member_id"], r["to_member_id"], r["relation_type"])
            for r in relations
        ]
        assert len(found) == len(set(found))
        return set(found)

    assert triples(client.get(f"{base}/relations").json()) == expected
    graph = client.get(f"{base}/members/neighborhood", params={"root": "b"}).json()
    assert triples(graph["relations"]) >= {("a", "b", "partner")}
    assert "married" not in {r["relation_type"] for r in graph["relations"]}


def test_only_portraits_of_people_shown_by_name_are_served(
    client, db, tree, base, link, headers, tmp_path, monkeypatch
):
    monkeypatch.setattr(settings, "DATA_PATH", tmp_path)
    folder = settings.media_root / tree.id
    folder.mkdir(parents=True)
    for name in ("living.jpg", "dead.jpg", "other.jpg"):
        (folder / name).write_bytes(b"x")
    url = f"{settings.API_PREFIX}/media/{tree.id}"
    add_member(
        db,
        tree,
        "a",
        first_name="A",
        last_name="W",
        date_of_birth="1980",
        image_data=f"{url}/living.jpg",
    )
    add_member(
        db,
        tree,
        "b",
        first_name="B",
        last_name="W",
        deceased=True,
        image_data=f"{url}/dead.jpg",
    )

    assert client.get(f"{url}/living.jpg").status_code == 404
    assert client.get(f"{url}/other.jpg").status_code == 404
    assert client.get(f"{url}/dead.jpg").status_code == 200
    assert client.get(f"{url}/living.jpg", headers=headers).status_code == 200


@pytest.mark.parametrize(
    "path",
    [
        "events",
        "stories",
        "documents",
        "gallery/images",
        "tasks",
        "sections",
        "saved-views",
        "quality-report",
        "statistics",
        "search?q=Weber",
    ],
)
def test_signing_in_does_not_get_around_it(client, db, tree, base, link, headers, path):
    """These routes have no reduced version, so the link never opens them."""
    visitor = auth(make_user(db, "visitor"))
    assert client.get(f"{base}/{path}", headers=headers).status_code == 200
    assert client.get(f"{base}/{path}", headers=visitor).status_code == 403


def test_signed_in_visitor_is_shown_the_same_as_an_anonymous_one(
    client, db, tree, base, link, headers
):
    add_member(db, tree, "a", first_name="A", last_name="W", date_of_birth="1980")
    visitor = make_user(db, "visitor")
    assert hidden_ids(client, base, headers=auth(visitor)) == {"a"}

    # People the workspace is shared with see everyone, link or not.
    share(db, tree, visitor, "viewer")
    for member_headers in (auth(visitor), headers):
        res = client.get(f"{base}/members", headers=member_headers)
        assert res.json()[0]["firstName"] == "A"


def test_owner_can_show_everyone_and_a_new_link_hides_again(
    client, db, tree, base, link, headers
):
    add_member(db, tree, "a", first_name="A", last_name="W", date_of_birth="1980")
    assert link["public_hide_living"] is True

    res = client.put(
        f"{base}/public/hide-living", headers=headers, json={"hide_living": False}
    )
    assert res.status_code == 200
    assert res.json()["public_hide_living"] is False
    assert hidden_ids(client, base) == set()
    assert client.get(f"{base}/members").json()[0]["firstName"] == "A"

    # Saving the same role again is not a new link.
    res = client.patch(f"{base}/public", headers=headers, json={"public_role": "viewer"})
    assert res.json()["public_hide_living"] is False

    client.patch(f"{base}/public", headers=headers, json={"public_role": None})
    res = client.patch(f"{base}/public", headers=headers, json={"public_role": "viewer"})
    assert res.json()["public_hide_living"] is True
    assert hidden_ids(client, base) == {"a"}


def test_only_the_owner_of_a_public_workspace_can_change_it(
    client, db, tree, base, headers
):
    editor = make_user(db, "editor")
    share(db, tree, editor, "editor")
    body = {"hide_living": False}
    url = f"{base}/public/hide-living"
    assert client.put(url, headers=headers, json=body).status_code == 400
    client.patch(f"{base}/public", headers=headers, json={"public_role": "viewer"})
    assert client.put(url, headers=auth(editor), json=body).status_code == 403
    assert client.put(url, json=body).status_code == 401
    db.expire_all()
    assert db.get(Workspace, tree.id).public_hide_living is True


def test_section_links_hide_living_people_on_their_own(client, db, tree, base):
    add_member(db, tree, "a", first_name="A", last_name="W", date_of_birth="1980")
    section_id = make_section(db, tree)
    db.add(SectionMember(section_id=section_id, member_id="a"))
    section_link = create_section_public_link(
        db, workspace_id=tree.id, section_id=section_id
    )
    db.commit()
    token = client.post(
        f"{base}/public/unlock", json={"password": "x", "link_id": section_link.id}
    ).json()["token"]
    visitor = {"X-Public-Workspace-Token": token}
    assert hidden_ids(client, base, headers=visitor) == {"a"}

    section_link.hide_living = False
    db.commit()
    assert hidden_ids(client, base, headers=visitor) == set()
