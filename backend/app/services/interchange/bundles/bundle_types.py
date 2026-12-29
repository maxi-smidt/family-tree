"""Typed shapes for GEDCOM rows and the encrypted `.treedb` bundle.

These ``TypedDict``s type the plain-dict data that flows through
``app.services.interchange.gedcom.gedcom``, ``app.api.routes.export_import``, and
``app.services.crypto_export``. A ``TypedDict`` is a plain ``dict`` at runtime,
so existing ``.get()`` / ``dict(bundle)`` / mutation code keeps working.
"""

from typing import NotRequired, TypedDict

# ---------------------------------------------------------------------------
# GEDCOM row shapes
# ---------------------------------------------------------------------------


class GedcomMember(TypedDict, total=False):
    """Member row consumed/produced by the GEDCOM serializer/parser.

    ``id`` is always present; every other key may be absent (serializer) or
    ``None`` (parser).
    """

    id: str
    academic_title: str | None
    first_name: str | None
    middle_names: str | None
    baptismal_name: str | None
    last_name: str | None
    maiden_name: str | None
    gender: str | None
    date_of_birth: str | None
    date_of_death: str | None
    date_of_birth_sort: str | None
    date_of_death_sort: str | None
    name_normalized: str
    deceased: bool
    birthplace: str | None
    hometown: str | None
    cemetery: str | None
    additional_data: str | None
    places_lived: str | None
    image_data: str | None
    is_collapsed: bool
    position_x: float
    position_y: float
    adopted: bool


class GedcomRelation(TypedDict):
    """Relation row consumed/produced by the GEDCOM serializer/parser."""

    from_member_id: str
    to_member_id: str
    relation_type: str


class GedcomDocument(TypedDict, total=False):
    """Document row consumed by the GEDCOM serializer."""

    id: str
    title: str | None
    document_date: str | None
    description: str | None


class GedcomDocumentFile(TypedDict, total=False):
    """Document-file row consumed by the GEDCOM serializer."""

    document_id: str
    kind: str
    url: str | None
    mime_type: str | None
    filename: str | None


class GedcomCitation(TypedDict):
    """Citation row consumed by the GEDCOM serializer."""

    document_id: str
    member_id: str


class GedcomEvent(TypedDict):
    """Event row consumed/produced by the GEDCOM serializer/parser."""

    id: str
    event_type: str
    date: str
    location: str | None
    description: str | None


class GedcomEventLink(TypedDict):
    """Event-member link consumed/produced by the GEDCOM serializer/parser."""

    event_id: str
    member_id: str


class GedcomEventDocumentLink(TypedDict):
    """Event-document link consumed by the GEDCOM serializer."""

    event_id: str
    document_id: str


BundleCitationRow = GedcomCitation
"""Citation/document-member link row used inside bundles."""


class GedcomRecord(TypedDict):
    """Recursive node produced by ``_build_record_tree``."""

    xref: str | None
    tag: str
    value: str
    children: list["GedcomRecord"]


class GedcomParseResult(TypedDict):
    """Return shape of ``gedcom.parse_gedcom``."""

    members: list[GedcomMember]
    relations: list[GedcomRelation]
    events: list[GedcomEvent]
    event_links: list[GedcomEventLink]
    _head_file: NotRequired[str | None]


# ---------------------------------------------------------------------------
# Bundle row shapes (raw ORM-column dicts used by export/import)
# ---------------------------------------------------------------------------


class BundleMemberRow(TypedDict, total=False):
    id: str
    workspace_id: str
    gender: str | None
    academic_title: str | None
    first_name: str | None
    middle_names: str | None
    baptismal_name: str | None
    last_name: str | None
    maiden_name: str | None
    image_data: str | None
    date_of_birth: str | None
    date_of_death: str | None
    date_of_birth_sort: str | None
    date_of_death_sort: str | None
    additional_data: str | None
    birthplace: str | None
    hometown: str | None
    cemetery: str | None
    places_lived: str | None
    deceased: bool
    adopted: bool
    is_collapsed: bool
    position_x: float
    position_y: float


class BundleRelationRow(TypedDict, total=False):
    workspace_id: str
    from_member_id: str
    to_member_id: str
    relation_type: str


class BundleRelationTypeRow(TypedDict, total=False):
    id: str
    description: str | None
    label: str | None
    color: str | None
    stroke_width: int | None
    stroke_dasharray: str | None


class BundleDiseaseRow(TypedDict, total=False):
    id: str
    workspace_id: str
    member_id: str
    name: str | None
    carrier_status: str | None
    inheritance_pattern: str | None
    diagnosis_date: str | None
    notes: str | None


class BundleTaskRow(TypedDict, total=False):
    id: str
    workspace_id: str
    title: str | None
    notes: str | None
    done: bool
    created_at: str | None
    done_at: str | None


class BundleTaskLinkRow(TypedDict, total=False):
    task_id: str
    member_id: str


class BundleGalleryImageRow(TypedDict, total=False):
    id: str
    workspace_id: str
    image_data: str | None
    title: str | None
    description: str | None
    created_at: str | None
    uploaded_at: str | None


class BundleGalleryLinkRow(TypedDict, total=False):
    gallery_image_id: str
    member_id: str
    x: float | None
    y: float | None
    w: float | None
    h: float | None


class BundleUnknownFaceRow(TypedDict, total=False):
    id: str
    gallery_image_id: str
    x: float | None
    y: float | None
    w: float | None
    h: float | None
    task_id: str | None
    created_at: str | None


class BundleEventRow(TypedDict, total=False):
    id: str
    workspace_id: str
    event_type: str | None
    date: str | None
    location: str | None
    description: str | None
    created_at: str | None


class BundleEventLinkRow(TypedDict, total=False):
    event_id: str
    member_id: str


class BundleStoryRow(TypedDict, total=False):
    id: str
    workspace_id: str
    title: str | None
    content: str | None
    date: str | None
    created_at: str | None
    updated_at: str | None


class BundleStoryLinkRow(TypedDict, total=False):
    story_id: str
    member_id: str


class BundleDocumentRow(TypedDict, total=False):
    id: str
    workspace_id: str
    title: str | None
    document_date: str | None
    description: str | None
    created_at: str | None
    updated_at: str | None


class BundleDocumentFileRow(TypedDict, total=False):
    id: str
    workspace_id: str
    document_id: str
    kind: str | None
    filename: str | None
    url: str | None
    mime_type: str | None
    size: int | None
    created_at: str | None


class BundleDocumentFileTextRow(TypedDict, total=False):
    document_file_id: str
    workspace_id: str
    language: str | None
    markdown: str
    machine_markdown: str | None
    source: str
    provider: str | None
    model: str | None
    status: str | None
    error: str | None
    edited_by: str | None
    edited_at: str | None
    created_at: str | None
    updated_at: str | None


class BundleMemberFieldCitationRow(TypedDict, total=False):
    id: str
    workspace_id: str
    member_id: str
    field: str
    document_id: str
    document_file_id: str | None
    page: int | None
    quote: str | None
    quote_prefix: str | None
    quote_suffix: str | None
    note: str | None
    created_by: str | None
    created_at: str | None
    updated_at: str | None


class BundleDocumentMemberLinkRow(TypedDict, total=False):
    document_id: str
    member_id: str


class BundleEventDocumentLinkRow(TypedDict, total=False):
    event_id: str
    document_id: str


class BundleStoryDocumentLinkRow(TypedDict, total=False):
    story_id: str
    document_id: str


class BundleSectionRow(TypedDict, total=False):
    id: str
    workspace_id: str
    name: str
    position: int
    created_at: str | None


class BundleSectionMemberRow(TypedDict, total=False):
    section_id: str
    member_id: str


class BundleSavedViewRow(TypedDict, total=False):
    id: str
    workspace_id: str
    owner_id: str
    name: str
    focus_member_id: str | None
    ancestor_depth: int
    descendant_depth: int
    include_partners: bool
    filters: dict[str, object]
    config_version: int
    created_at: str | None
    updated_at: str | None


class BundleSavedViewSectionRow(TypedDict, total=False):
    saved_view_id: str
    section_id: str
    workspace_id: str


class BundleSavedViewPositionRow(TypedDict, total=False):
    saved_view_id: str
    node_id: str
    position_x: float
    position_y: float


# ---------------------------------------------------------------------------
# Versioned bundle shapes
# ---------------------------------------------------------------------------


class TreeBundleV2(TypedDict, total=False):
    """Legacy v1.6 bundle; only the keys needed for migration are typed."""

    version: int
    sources: list[dict[str, object]]
    source_evidence: list[dict[str, object]]
    citations: list[dict[str, object]]
    story_attachments: list[dict[str, object]]


class TreeBundleV3(TypedDict, total=False):
    version: int
    app_version: str
    exported_at: str
    tree: dict[str, str]
    members: list[BundleMemberRow]
    relations: list[BundleRelationRow]
    relation_types: list[BundleRelationTypeRow]
    diseases: list[BundleDiseaseRow]
    gallery_images: list[BundleGalleryImageRow]
    gallery_links: list[BundleGalleryLinkRow]
    events: list[BundleEventRow]
    event_links: list[BundleEventLinkRow]
    stories: list[BundleStoryRow]
    story_links: list[BundleStoryLinkRow]
    documents: list[BundleDocumentRow]
    document_files: list[BundleDocumentFileRow]
    document_member_links: list[BundleDocumentMemberLinkRow]
    event_document_links: list[BundleEventDocumentLinkRow]
    story_document_links: list[BundleStoryDocumentLinkRow]


class TreeBundleV4(TypedDict, total=False):
    """Current bundle shape produced by ``export_tree``."""

    version: int
    app_version: str
    exported_at: str
    tree: dict[str, str]
    members: list[BundleMemberRow]
    relations: list[BundleRelationRow]
    relation_types: list[BundleRelationTypeRow]
    diseases: list[BundleDiseaseRow]
    tasks: list[BundleTaskRow]
    task_links: list[BundleTaskLinkRow]
    gallery_images: list[BundleGalleryImageRow]
    gallery_links: list[BundleGalleryLinkRow]
    unknown_faces: list[BundleUnknownFaceRow]
    events: list[BundleEventRow]
    event_links: list[BundleEventLinkRow]
    stories: list[BundleStoryRow]
    story_links: list[BundleStoryLinkRow]
    documents: list[BundleDocumentRow]
    document_files: list[BundleDocumentFileRow]
    document_member_links: list[BundleDocumentMemberLinkRow]
    event_document_links: list[BundleEventDocumentLinkRow]
    story_document_links: list[BundleStoryDocumentLinkRow]


class TreeBundleV5(TypedDict, total=False):
    """Bundle shape of v2.0 to v2.1.

    Adds sections, their explicit membership/layout overlay, and saved views —
    the workspace concepts introduced by #982/#986 that a v4 bundle predates.
    Cross-workspace identity links are deliberately never part of this format;
    see the "Identity links" note in ``export_import.export_tree``.
    """

    version: int
    app_version: str
    exported_at: str
    tree: dict[str, str]
    members: list[BundleMemberRow]
    relations: list[BundleRelationRow]
    relation_types: list[BundleRelationTypeRow]
    diseases: list[BundleDiseaseRow]
    tasks: list[BundleTaskRow]
    task_links: list[BundleTaskLinkRow]
    gallery_images: list[BundleGalleryImageRow]
    gallery_links: list[BundleGalleryLinkRow]
    unknown_faces: list[BundleUnknownFaceRow]
    events: list[BundleEventRow]
    event_links: list[BundleEventLinkRow]
    stories: list[BundleStoryRow]
    story_links: list[BundleStoryLinkRow]
    documents: list[BundleDocumentRow]
    document_files: list[BundleDocumentFileRow]
    document_member_links: list[BundleDocumentMemberLinkRow]
    event_document_links: list[BundleEventDocumentLinkRow]
    story_document_links: list[BundleStoryDocumentLinkRow]
    sections: list[BundleSectionRow]
    section_members: list[BundleSectionMemberRow]
    saved_views: list[BundleSavedViewRow]
    saved_view_sections: list[BundleSavedViewSectionRow]
    saved_view_positions: list[BundleSavedViewPositionRow]


class TreeBundleV6(TreeBundleV5, total=False):
    """Bundle shape of early v2.2.

    Adds the Markdown text of document files (#1121).
    """

    document_file_texts: list[BundleDocumentFileTextRow]


class TreeBundleV7(TreeBundleV6, total=False):
    """Current bundle shape produced by ``export_tree``.

    Adds documents cited as evidence for person fields.
    """

    member_field_citations: list[BundleMemberFieldCitationRow]


TreeBundle = (
    TreeBundleV2
    | TreeBundleV3
    | TreeBundleV4
    | TreeBundleV5
    | TreeBundleV6
    | TreeBundleV7
)
"""Any bundle version that ``migrate_bundle`` knows how to read."""
