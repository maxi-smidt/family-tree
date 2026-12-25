"""Which share area every part of an activity entry belongs to (#1101).

The activity log repeats content: labels, field diffs and the snapshots undo
restores from. Whoever may not see an area must not read it here either, so
every target type and every snapshot key is assigned to its area below.
``None`` marks workspace-level or Tree data, which every share can see.

A test compares both maps with what the code records. For someone with a
hidden area, anything still missing here is left out rather than shown.
"""

from __future__ import annotations

import json
from collections.abc import Collection, Iterable, Mapping

from app.models import ContentType
from app.schemas.activity import UndoSkippedItem
from app.services.members.member_visibility import MEMBER_FIELD_AREAS
from app.services.workspaces.visibility import CONTENT_AREAS

TARGET_AREAS: dict[str, str | None] = {
    "content_scope": None,
    "disease": "diseases",
    "document": "sources",
    "document_file": "sources",
    "event": "events",
    "gallery_image": "gallery",
    "import": None,
    "member": None,
    "merge": None,
    "relation": None,
    "section": None,
    "share": None,
    "story": "stories",
    "task": "tasks",
    "tree": None,
}

# Keys of the snapshots in ``activity_snapshots``. The undo log reports what
# it restored and skipped under the same names.
SNAPSHOT_KEY_AREAS: dict[str, str | None] = {
    "citation_ids": "sources",
    "citations": "sources",
    "content_scopes": None,  # filtered per entry, see ``_redact``
    "disease": "diseases",
    "diseases": "diseases",
    "document": "sources",
    "document_file": "sources",
    "document_file_text": "sources",
    "document_links": "sources",
    "event": "events",
    "event_links": "events",
    "file_texts": "sources",
    "files": "sources",
    "gallery_image": "gallery",
    "gallery_links": "gallery",
    "member": None,
    "member_links": None,
    "relation": None,
    "relations": None,
    "section_links": None,
    "story": "stories",
    "story_links": "stories",
    "task_links": "tasks",
    "trashed_media": None,  # only on photo and document entries
    "version": None,
}

# The rows an undo puts back besides the entry's own record. The other child
# keys are bare links: they come back with the record they hang on, just as
# they left with it.
_RESTORED_CONTENT_KEYS = ("diseases", "citations")

_KEY_AREAS: dict[str, str | None] = {**SNAPSHOT_KEY_AREAS, **MEMBER_FIELD_AREAS}

# Every one of these holds a delete snapshot.
_SNAPSHOT_HOLDERS = frozenset({"snapshot", "removed"})


def visible_target_types(hidden_areas: Collection[str]) -> frozenset[str]:
    """The target types someone may see entries of."""
    return frozenset(
        target_type
        for target_type, area in TARGET_AREAS.items()
        if area is None or area not in hidden_areas
    )


def _content_type_hidden(content_type: str, hidden_areas: Collection[str]) -> bool:
    try:
        return CONTENT_AREAS[ContentType(content_type)] in hidden_areas
    except ValueError:
        return True


def _redact(value: object, hidden_areas: Collection[str]) -> object:
    """Copy ``value`` without anything that belongs to a hidden area.

    Snapshots nest inside other details (a merge keeps the removed person's
    snapshot next to field values), so the keys are looked for at any depth.
    """
    if isinstance(value, list):
        return [
            _redact(item, hidden_areas)
            for item in value
            if not _hidden_item(item, hidden_areas)
        ]
    if not isinstance(value, dict):
        return value
    result: dict[str, object] = {}
    for key, item in value.items():
        if _KEY_AREAS.get(key) in hidden_areas:
            continue
        if key == "content_scopes" and isinstance(item, dict):
            item = {
                scope: section
                for scope, section in item.items()
                if not _content_type_hidden(scope.partition(":")[0], hidden_areas)
            }
        elif key == "levels":  # a share's level per area, not content
            result[key] = item
            continue
        elif key in _SNAPSHOT_HOLDERS and isinstance(item, dict):
            item = {k: v for k, v in item.items() if k in SNAPSHOT_KEY_AREAS}
        result[key] = _redact(item, hidden_areas)
    return result


def _hidden_item(item: object, hidden_areas: Collection[str]) -> bool:
    """Whether a list entry names a hidden area: a reference an undo skipped,
    or a record whose section was changed."""
    if not isinstance(item, dict):
        return False
    table = item.get("table")
    if isinstance(table, str) and _KEY_AREAS.get(table) in hidden_areas:
        return True
    content_type = item.get("content_type")
    return isinstance(content_type, str) and _content_type_hidden(
        content_type, hidden_areas
    )


def redact_details(details: str | None, hidden_areas: Collection[str]) -> str | None:
    """An entry's ``details`` for someone who can't see ``hidden_areas``.

    A field diff that only touched hidden fields disappears altogether, so
    the entry reads like an update that recorded no details.
    """
    if not details or not hidden_areas:
        return details
    try:
        parsed = json.loads(details)
    except ValueError:
        return None
    redacted = _redact(parsed, hidden_areas)
    if redacted == parsed:
        return details
    if isinstance(redacted, dict) and not any(redacted.values()):
        return None
    return json.dumps(redacted)


def redact_restored[T](
    restored: Mapping[str, T], hidden_areas: Collection[str]
) -> dict[str, T]:
    """The restored tables of an undo, without those of hidden areas."""
    return {
        table: value
        for table, value in restored.items()
        if _KEY_AREAS.get(table) not in hidden_areas
    }


def redact_skipped(
    skipped: Iterable[UndoSkippedItem], hidden_areas: Collection[str]
) -> list[UndoSkippedItem]:
    """The references an undo skipped, without those of hidden areas."""
    return [
        item for item in skipped if _KEY_AREAS.get(item.table) not in hidden_areas
    ]


def undo_areas(target_type: str, snapshot: Mapping[str, object]) -> set[str]:
    """Every area whose content undoing this delete would put back.

    That is the area of the deleted record itself, plus the areas of the
    content rows and person fields that went with it.
    """
    areas = {TARGET_AREAS.get(target_type) or "tree"}
    for key in _RESTORED_CONTENT_KEYS:
        area = SNAPSHOT_KEY_AREAS[key]
        if snapshot.get(key) and area is not None:
            areas.add(area)
    member = snapshot.get("member")
    if isinstance(member, Mapping):
        areas.update(
            area for field, area in MEMBER_FIELD_AREAS.items() if member.get(field)
        )
    return areas
