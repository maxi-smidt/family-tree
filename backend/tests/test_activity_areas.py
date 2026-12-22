"""Everything the activity log records is assigned to a share area (#1101)."""

import ast
import json
from collections.abc import Iterator
from pathlib import Path
from typing import get_type_hints

import pytest

import app
from app.services.activity import activity_snapshots
from app.services.activity.activity_areas import (
    SNAPSHOT_KEY_AREAS,
    TARGET_AREAS,
    redact_details,
    undo_areas,
    visible_target_types,
)
from app.services.activity.activity_undo import RESTORERS
from app.services.workspaces.restrictions import HIDEABLE_AREAS

APP_DIR = Path(app.__file__).parent

# The undo route logs under the type of the entry it undoes.
_FORWARDED = {"entry.target_type"}


def _recorded_target_types() -> Iterator[tuple[str, str]]:
    """``(place, target type)`` for every activity row the code writes."""
    for path in APP_DIR.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if not isinstance(node, ast.Call):
                continue
            name = ast.unparse(node.func).rpartition(".")[2]
            if name not in {"record_activity", "ActivityLog"}:
                continue
            place = f"{path.relative_to(APP_DIR)}:{node.lineno}"
            values = [k.value for k in node.keywords if k.arg == "target_type"]
            assert len(values) == 1, f"{place}: pass target_type as a keyword"
            value = values[0]
            if isinstance(value, ast.Constant):
                yield place, value.value
            elif name == "record_activity":
                source = ast.unparse(value)
                assert source in _FORWARDED, (
                    f"{place}: write target_type as a literal so this test can "
                    f"check its area, or extend the test ({source})"
                )


def test_every_recorded_target_type_has_an_area():
    recorded = dict(_recorded_target_types())
    assert len(recorded) > 40  # the scan still finds the calls
    missing = {p: t for p, t in recorded.items() if t not in TARGET_AREAS}
    assert not missing, (
        f"Add these target types to TARGET_AREAS in activity_areas.py: {missing}"
    )
    assert set(RESTORERS) <= set(TARGET_AREAS)


def test_every_snapshot_key_has_an_area():
    snapshots = [
        value
        for name, value in vars(activity_snapshots).items()
        if name.endswith("Snapshot")
        and name not in {"RowSnapshot", "DeleteSnapshot"}
        and hasattr(value, "__required_keys__")
    ]
    assert len(snapshots) == len(RESTORERS)
    keys = {key for snapshot in snapshots for key in get_type_hints(snapshot)}
    missing = keys - set(SNAPSHOT_KEY_AREAS)
    assert not missing, (
        f"Add these snapshot keys to SNAPSHOT_KEY_AREAS in activity_areas.py: {missing}"
    )


def test_areas_are_share_areas():
    areas = {*TARGET_AREAS.values(), *SNAPSHOT_KEY_AREAS.values()} - {None}
    assert areas == HIDEABLE_AREAS


@pytest.mark.parametrize("area", sorted(HIDEABLE_AREAS))
def test_hidden_area_loses_its_target_types(area):
    visible = visible_target_types({area})
    assert {t for t, a in TARGET_AREAS.items() if a == area}.isdisjoint(visible)
    assert {"member", "share", "tree"} <= visible


def _redacted(details: object, *hidden: str) -> object:
    result = redact_details(json.dumps(details), set(hidden))
    return None if result is None else json.loads(result)


def test_unknown_snapshot_keys_are_left_out():
    snapshot = {"version": 1, "member": {"id": "m"}, "brand_new": ["secret"]}
    assert _redacted({"snapshot": snapshot}, "tasks") == {
        "snapshot": {"version": 1, "member": {"id": "m"}}
    }
    assert _redacted({"snapshot": snapshot}) == {"snapshot": snapshot}


def test_field_diffs_lose_hidden_fields():
    diff = {
        "before": {"additional_data": "old", "hometown": "A"},
        "after": {"additional_data": "new", "hometown": "B"},
    }
    assert _redacted(diff, "stories") == {
        "before": {"hometown": "A"},
        "after": {"hometown": "B"},
    }
    only_notes = {"before": {"additional_data": "a"}, "after": {"additional_data": "b"}}
    assert _redacted(only_notes, "stories") is None
    assert _redacted(only_notes, "gallery") == only_notes


def test_person_merge_details_are_redacted_at_every_level():
    details = {
        "merge": {
            "version": 1,
            "keep_id": "keep",
            "removed": {
                "version": 1,
                "member": {"id": "gone", "additional_data": "n", "image_data": "p"},
                "diseases": [{"id": "d"}],
                "task_links": [{"task_id": "t"}],
                "content_scopes": {"disease:d": None, "story:s": "section"},
            },
            "keep_before": {"additional_data": "n", "image_data": "p", "hometown": "A"},
            "field_choices": {"additional_data": "b", "hometown": "a"},
        }
    }
    assert _redacted(details, "stories", "gallery", "diseases", "tasks") == {
        "merge": {
            "version": 1,
            "keep_id": "keep",
            "removed": {
                "version": 1,
                "member": {"id": "gone"},
                "content_scopes": {},
            },
            "keep_before": {"hometown": "A"},
            "field_choices": {"hometown": "a"},
        }
    }


def test_undo_and_rescope_logs_name_no_hidden_records():
    undo = {
        "undo_of": "x",
        "restored": {"member": "m", "task_links": 2},
        "skipped": [
            {"table": "event_links", "reason": "event e no longer exists"},
            {"table": "relations", "reason": "relation already exists"},
        ],
    }
    assert _redacted(undo, "tasks", "events") == {
        "undo_of": "x",
        "restored": {"member": "m"},
        "skipped": [{"table": "relations", "reason": "relation already exists"}],
    }
    changes = [
        {"content_type": "story", "content_id": "s"},
        {"content_type": "event", "content_id": "e"},
    ]
    assert _redacted({"changes": changes}, "stories") == {"changes": changes[1:]}


def test_share_levels_are_not_mistaken_for_content():
    details = {
        "before": {"levels": {"diseases": "hidden", "stories": "view"}},
        "after": {"levels": {"diseases": "view", "stories": "edit"}},
    }
    assert _redacted(details, "diseases", "stories") == details


def test_undo_areas_cover_the_record_and_what_it_brings_back():
    person = {"id": "m", "additional_data": None, "image_data": None}
    empty = {"member": person, "diseases": [], "citations": [], "task_links": [{}]}
    assert undo_areas("member", empty) == {"tree"}
    full = {
        "member": {**person, "additional_data": "n", "image_data": "p"},
        "diseases": [{"id": "d"}],
        "citations": [{"id": "c"}],
    }
    assert undo_areas("member", full) == {
        "tree",
        "stories",
        "gallery",
        "diseases",
        "sources",
    }
    assert undo_areas("relation", {"relation": {}}) == {"tree"}
    assert undo_areas("story", {"story": {}}) == {"stories"}
