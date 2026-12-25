/**
 * Data-access layer for the FastAPI backend.
 *
 * Each method takes a `workspaceId` and issues an HTTP request whose JSON payload
 * mirrors the backend row shapes (`MemberDB`, `RelationDB`, ...).
 */

import { api, uploadTimeoutMs } from "@/services/api";
import {
  Member,
  MemberDB,
  MemberSearchHitDB,
  MemberUpdate,
  RelationDB,
  RelationType,
  RelationTypeDB,
  WorkspaceSearchResultDB,
  mapMemberToDB,
} from "@/types/member";
import {
  MemberMergePreview,
  MemberMergeRequest,
  MergePreviewResult,
} from "@/types/merge";
import {
  GalleryImage,
  GalleryImageDB,
  GalleryMemberLink,
  GalleryMemberLinkDB,
  UnknownFaceDB,
} from "@/types/gallery";
import { EventDB, EventInput } from "@/types/event";
import { StoryDB, StoryInput } from "@/types/story";
import { ResearchTaskDB } from "@/types/task";
import { DiseaseDB, DiseaseInput, mapDiseaseInputToDB } from "@/types/disease";
import {
  DocumentDB,
  DocumentFileDB,
  DocumentFileTextDB,
  DocumentInput,
  DocumentSavePayload,
  DocumentSearchResultDB,
  DocumentUploadDB,
} from "@/types/document";
import {
  CitationAnchor,
  CitationInput,
  EvidenceCoverageDB,
  MemberFieldCitationDB,
  mapCitationAnchorToDB,
} from "@/types/citation";
import { GeocodeCandidate, GeocodeDB } from "@/types/geocode";
import { ActivityPageDB, ActivityUndoDB } from "@/types/activity";
import { QualityReport } from "@/types/quality";
import { StatisticsReport } from "@/types/statistics";
import { WorkspaceStorageUsageDB } from "@/types/storage";
import { PresenceRosterDB } from "@/types/presence";
import {
  SectionCreateInput,
  SectionDB,
  SectionDependentsDB,
  SectionDirection,
  SectionPreviewDB,
  SectionSuggestionDB,
  SectionUpdateInput,
} from "@/types/section";
import {
  SavedViewCreateInput,
  SavedViewDB,
  SavedViewUpdateInput,
} from "@/types/savedView";

// For writes that only the member store makes: it shows them right away, so the
// resulting live update must not make it load the whole tree again.
const OWN_CHANGE = { ownChange: true };

const base = (workspaceId: string) => `/workspaces/${workspaceId}`;

/** One scope (a section, or `null` for the whole workspace) still holding
 *  members the current page didn't reach — drives the "Continue into ..."
 *  controls (#989). */
export interface NeighborhoodContinuationDB {
  section_id: string | null;
  section_name: string | null;
  remaining_count: number;
}

export interface NeighborhoodDB {
  members: MemberDB[];
  relations: RelationDB[];
  root_id: string;
  truncated: boolean;
  total_member_count: number;
  next_cursor?: string | null;
  continuations?: NeighborhoodContinuationDB[];
  // Whether one more generation up or down would reach anyone new.
  expandable?: boolean;
}

function contentPath(
  workspaceId: string,
  resource: string,
  originSectionId?: string,
): string {
  const path = `${base(workspaceId)}/${resource}`;
  return originSectionId
    ? `${path}?origin_section_id=${encodeURIComponent(originSectionId)}`
    : path;
}

export class WorkspaceService {
  // --- Relation types ------------------------------------------------------
  /** The relation type registry is instance-wide, not per tree. */
  static getRelationTypes() {
    return api.get<RelationTypeDB[]>("/relation-types");
  }

  // --- Members -------------------------------------------------------------
  static getMembers(workspaceId: string, surface = false) {
    const url = surface
      ? `${base(workspaceId)}/members?surface=true`
      : `${base(workspaceId)}/members`;
    return api.get<MemberDB[]>(url);
  }

  static getMember(workspaceId: string, id: string) {
    return api.get<MemberDB>(`${base(workspaceId)}/members/${id}`);
  }

  /** `sections` scopes the traversal to those sections; `cursor` (from a
   *  previous response's `next_cursor`) continues that same request where it
   *  left off — replay it with identical `root`/`up`/`down`/`partners`/
   *  `sections`/`budget`, or the backend rejects it (#983, #989). */
  static getNeighborhood(
    workspaceId: string,
    root?: string,
    up = 3,
    down = 3,
    partners = true,
    sections?: string[],
    budget?: number,
    cursor?: string,
  ) {
    const params = new URLSearchParams({
      up: String(up),
      down: String(down),
      partners: String(partners),
    });
    if (root) params.set("root", root);
    if (budget !== undefined) params.set("budget", String(budget));
    if (cursor) params.set("cursor", cursor);
    for (const sectionId of sections ?? [])
      params.append("sections", sectionId);
    return api.get<NeighborhoodDB>(
      `${base(workspaceId)}/members/neighborhood?${params}`,
    );
  }

  static searchMembers(workspaceId: string, q: string, limit = 20) {
    const params = new URLSearchParams({ q, limit: String(limit) });
    return api.get<MemberDB[]>(`${base(workspaceId)}/members/search?${params}`);
  }

  /** Paginated, section-aware search of the whole readable workspace, not
   *  just the currently loaded graph (#1024). Authenticated callers only. */
  static searchWorkspace(
    workspaceId: string,
    q: string,
    limit = 20,
    cursor?: string,
  ) {
    const params = new URLSearchParams({ q, limit: String(limit) });
    if (cursor) params.set("cursor", cursor);
    return api.get<WorkspaceSearchResultDB>(
      `${base(workspaceId)}/search?${params}`,
    );
  }

  /** Search readable workspaces other than the active one. */
  static searchOtherTrees(
    q: string,
    excludeWorkspaceId?: string,
    perTreeLimit = 8,
    limit = 40,
  ) {
    const params = new URLSearchParams({
      q,
      per_tree_limit: String(perTreeLimit),
      limit: String(limit),
    });
    if (excludeWorkspaceId) {
      params.set("exclude_workspace_id", excludeWorkspaceId);
    }
    return api.get<MemberSearchHitDB[]>(`/search?${params}`);
  }

  static getRelations(workspaceId: string) {
    return api.get<RelationDB[]>(`${base(workspaceId)}/relations`);
  }

  static addMember(
    workspaceId: string,
    member: Member,
    originSectionId?: string,
  ) {
    return api.post(
      contentPath(workspaceId, `members`, originSectionId),
      mapMemberToDB(member),
      undefined,
      OWN_CHANGE,
    );
  }

  static removeMember(workspaceId: string, memberId: string) {
    return api.del(
      `${base(workspaceId)}/members/${memberId}`,
      undefined,
      OWN_CHANGE,
    );
  }

  static updateMember(
    workspaceId: string,
    id: string,
    changes: MemberUpdate,
    originSectionId?: string,
  ): Promise<MemberDB | undefined> {
    if (Object.keys(changes).length === 0) return Promise.resolve(undefined);
    return api.patch<MemberDB>(
      contentPath(workspaceId, `members/${id}`, originSectionId),
      changes,
      OWN_CHANGE,
    );
  }

  static updateMemberPosition(
    workspaceId: string,
    id: string,
    x: number,
    y: number,
  ) {
    return api.patch(`${base(workspaceId)}/members/${id}`, {
      positionX: x,
      positionY: y,
    });
  }

  /** Persist many member positions in a single request (re-layout / drag). */
  static updateMemberPositions(
    workspaceId: string,
    positions: { id: string; positionX: number; positionY: number }[],
  ) {
    if (positions.length === 0) return Promise.resolve();
    return api.patch(
      `${base(workspaceId)}/members/positions`,
      positions,
      OWN_CHANGE,
    );
  }

  /** Persist collapse/expand state for many members in a single request. */
  static updateMemberCollapsedBulk(
    workspaceId: string,
    updates: { id: string; isCollapsed: boolean }[],
  ) {
    if (updates.length === 0) return Promise.resolve();
    return api.patch(
      `${base(workspaceId)}/members/collapsed`,
      updates,
      OWN_CHANGE,
    );
  }

  static addRelation(
    workspaceId: string,
    fromId: string,
    toId: string,
    type: RelationType,
  ) {
    return api.post(
      `${base(workspaceId)}/relations`,
      {
        from_member_id: fromId,
        to_member_id: toId,
        relation_type: type,
      },
      undefined,
      OWN_CHANGE,
    );
  }

  static removeRelation(
    workspaceId: string,
    fromId: string,
    toId: string,
    type: RelationType,
  ) {
    return api.del(
      `${base(workspaceId)}/relations`,
      {
        from_member_id: fromId,
        to_member_id: toId,
        relation_type: type,
      },
      OWN_CHANGE,
    );
  }

  // --- Gallery -------------------------------------------------------------
  static getGalleryImages(workspaceId: string) {
    return api.get<GalleryImageDB[]>(`${base(workspaceId)}/gallery/images`);
  }

  static getGalleryMemberLinks(workspaceId: string) {
    return api.get<GalleryMemberLinkDB[]>(`${base(workspaceId)}/gallery/links`);
  }

  /** Stream a picked image file to the gallery as multipart form-data. The
   *  bytes never become a base64 data URL in JS state or the request body; the
   *  backend streams them to disk and applies all image safeguards. */
  static uploadGalleryImage(
    workspaceId: string,
    id: string,
    file: File,
    meta: {
      title: string | null;
      description: string | null;
      memberIds: string[];
    },
    now: string,
    originSectionId?: string,
  ) {
    const formData = new FormData();
    formData.append("id", id);
    formData.append("image", file);
    if (meta.title !== null) formData.append("title", meta.title);
    if (meta.description !== null)
      formData.append("description", meta.description);
    // created_at (photo-taken date) is left for the backend to fill in from
    // the image's EXIF data, or leave null — only uploaded_at is "now".
    formData.append("uploaded_at", now);
    for (const memberId of meta.memberIds)
      formData.append("member_ids", memberId);
    return api.postForm<GalleryImageDB>(
      contentPath(workspaceId, `gallery/images`, originSectionId),
      formData,
    );
  }

  static setGalleryImageLinks(
    workspaceId: string,
    imageId: string,
    links: GalleryMemberLink[],
  ) {
    return api.put(`${base(workspaceId)}/gallery/images/${imageId}/links`, {
      links: links.map((link) => ({
        member_id: link.memberId,
        x: link.x,
        y: link.y,
        w: link.w,
        h: link.h,
      })),
    });
  }

  static updateGalleryImage(
    workspaceId: string,
    id: string,
    changes: Partial<GalleryImage>,
  ) {
    // Only metadata is editable — image bytes are immutable after upload, so
    // imageData is intentionally never sent back (it only carries the stored
    // media URL).
    const body: Record<string, unknown> = {};
    if (changes.title !== undefined) body.title = changes.title;
    if (changes.description !== undefined)
      body.description = changes.description;
    if (changes.createdAt !== undefined) body.createdAt = changes.createdAt;
    if (Object.keys(body).length === 0) return Promise.resolve();
    return api.patch(`${base(workspaceId)}/gallery/images/${id}`, body);
  }

  static removeGalleryImage(workspaceId: string, id: string) {
    return api.del(`${base(workspaceId)}/gallery/images/${id}`);
  }

  // --- Gallery: unknown-face tags (issue #736) ------------------------------
  static getGalleryUnknownFaces(workspaceId: string) {
    return api.get<UnknownFaceDB[]>(
      `${base(workspaceId)}/gallery/unknown-faces`,
    );
  }

  /** Tag a face region as an unknown person; the backend creates exactly one
   *  open, tree-level research task and returns the linked face row. */
  static addGalleryUnknownFace(
    workspaceId: string,
    imageId: string,
    face: {
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      createdAt: string;
      taskTitle: string | null;
      taskNotes: string | null;
    },
  ) {
    return api.post<UnknownFaceDB>(
      `${base(workspaceId)}/gallery/images/${imageId}/unknown-faces`,
      {
        id: face.id,
        x: face.x,
        y: face.y,
        w: face.w,
        h: face.h,
        created_at: face.createdAt,
        task_title: face.taskTitle,
        task_notes: face.taskNotes,
      },
    );
  }

  static updateGalleryUnknownFace(
    workspaceId: string,
    faceId: string,
    region: { x: number; y: number; w: number; h: number },
  ) {
    return api.patch<UnknownFaceDB>(
      `${base(workspaceId)}/gallery/unknown-faces/${faceId}`,
      region,
    );
  }

  static resolveGalleryUnknownFace(
    workspaceId: string,
    faceId: string,
    memberId: string,
  ) {
    return api.post(
      `${base(workspaceId)}/gallery/unknown-faces/${faceId}/resolve`,
      {
        member_id: memberId,
      },
    );
  }

  static removeGalleryUnknownFace(workspaceId: string, faceId: string) {
    return api.del(`${base(workspaceId)}/gallery/unknown-faces/${faceId}`);
  }

  // --- Events --------------------------------------------------------------
  static getEvents(workspaceId: string) {
    return api.get<EventDB[]>(`${base(workspaceId)}/events`);
  }

  static getEventMemberLinks(workspaceId: string) {
    return api.get<{ event_id: string; member_id: string }[]>(
      `${base(workspaceId)}/events/links`,
    );
  }

  static addEvent(
    workspaceId: string,
    id: string,
    event: EventInput,
    now: string,
    memberIds: string[] = [],
    originSectionId?: string,
  ) {
    return api.post(contentPath(workspaceId, `events`, originSectionId), {
      id,
      event_type: event.eventType,
      date: event.date,
      location: event.location || null,
      description: event.description || null,
      created_at: now,
      member_ids: memberIds,
    });
  }

  static setEventLinks(
    workspaceId: string,
    eventId: string,
    memberIds: string[],
  ) {
    return api.put(`${base(workspaceId)}/events/${eventId}/links`, {
      member_ids: memberIds,
    });
  }

  static updateEvent(workspaceId: string, id: string, event: EventInput) {
    return api.patch(`${base(workspaceId)}/events/${id}`, {
      event_type: event.eventType,
      date: event.date,
      location: event.location || null,
      description: event.description || null,
    });
  }

  static removeEvent(workspaceId: string, id: string) {
    return api.del(`${base(workspaceId)}/events/${id}`);
  }

  static setEventDocuments(
    workspaceId: string,
    eventId: string,
    documentIds: string[],
  ) {
    return api.put(`${base(workspaceId)}/events/${eventId}/documents`, {
      document_ids: documentIds,
    });
  }

  // --- Geocode -------------------------------------------------------------
  static geocodeLocations(workspaceId: string, locations: string[]) {
    return api.post<GeocodeDB[]>(`${base(workspaceId)}/geocode`, { locations });
  }

  static geocodePreview(workspaceId: string, q: string) {
    return api.get<GeocodeDB>(
      `${base(workspaceId)}/geocode/preview?q=${encodeURIComponent(q)}`,
    );
  }

  static geocodeOverride(
    workspaceId: string,
    body: { query: string; lat: number; lon: number; display_name?: string },
  ) {
    return api.post<GeocodeDB>(`${base(workspaceId)}/geocode/override`, body);
  }

  static geocodeSearch(workspaceId: string, q: string, limit = 5) {
    return api.get<GeocodeCandidate[]>(
      `${base(workspaceId)}/geocode/search?q=${encodeURIComponent(q)}&limit=${limit}`,
    );
  }

  // --- Stories -------------------------------------------------------------
  static getStories(workspaceId: string) {
    return api.get<StoryDB[]>(`${base(workspaceId)}/stories`);
  }

  static getStoryMemberLinks(workspaceId: string) {
    return api.get<{ story_id: string; member_id: string }[]>(
      `${base(workspaceId)}/stories/links`,
    );
  }

  static addStory(
    workspaceId: string,
    id: string,
    story: StoryInput,
    now: string,
    memberIds: string[] = [],
    originSectionId?: string,
  ) {
    return api.post(contentPath(workspaceId, `stories`, originSectionId), {
      id,
      title: story.title,
      content: story.content,
      date: story.date ?? null,
      created_at: now,
      updated_at: now,
      member_ids: memberIds,
    });
  }

  static setStoryLinks(
    workspaceId: string,
    storyId: string,
    memberIds: string[],
  ) {
    return api.put(`${base(workspaceId)}/stories/${storyId}/links`, {
      member_ids: memberIds,
    });
  }

  static updateStory(
    workspaceId: string,
    id: string,
    story: StoryInput,
    updatedAt: string,
  ) {
    return api.patch(`${base(workspaceId)}/stories/${id}`, {
      title: story.title,
      content: story.content,
      date: story.date ?? null,
      updated_at: updatedAt,
    });
  }

  static removeStory(workspaceId: string, id: string) {
    return api.del(`${base(workspaceId)}/stories/${id}`);
  }

  static setStoryDocuments(
    workspaceId: string,
    storyId: string,
    documentIds: string[],
  ) {
    return api.put(`${base(workspaceId)}/stories/${storyId}/documents`, {
      document_ids: documentIds,
    });
  }

  // --- Research tasks ------------------------------------------------------
  static getTasks(workspaceId: string) {
    return api.get<ResearchTaskDB[]>(`${base(workspaceId)}/tasks`);
  }

  static addTask(
    workspaceId: string,
    id: string,
    title: string,
    notes: string | null,
    createdAt: string,
    memberIds: string[] = [],
    originSectionId?: string,
  ) {
    return api.post<ResearchTaskDB>(
      contentPath(workspaceId, `tasks`, originSectionId),
      {
        id,
        title,
        notes,
        created_at: createdAt,
        member_ids: memberIds,
      },
    );
  }

  static setTaskLinks(
    workspaceId: string,
    taskId: string,
    memberIds: string[],
  ) {
    return api.put(`${base(workspaceId)}/tasks/${taskId}/links`, {
      member_ids: memberIds,
    });
  }

  static updateTask(
    workspaceId: string,
    id: string,
    title: string,
    notes: string | null,
    done: boolean,
    doneAt: string | null,
  ) {
    return api.patch<ResearchTaskDB>(`${base(workspaceId)}/tasks/${id}`, {
      title,
      notes,
      done,
      done_at: doneAt,
    });
  }

  static removeTask(workspaceId: string, id: string) {
    return api.del(`${base(workspaceId)}/tasks/${id}`);
  }

  // --- Documents -----------------------------------------------------------
  static getDocuments(workspaceId: string) {
    return api.get<DocumentDB[]>(`${base(workspaceId)}/documents`);
  }

  static async fetchMatriculaImage(
    workspaceId: string,
    url: string,
    signal?: AbortSignal,
    originSectionId?: string,
  ): Promise<File> {
    const response = await api.getRaw(
      `${base(workspaceId)}/documents/matricula-image`,
      { url, origin_section_id: originSectionId },
      signal,
    );
    const blob = await response.blob();
    const filename =
      /filename="([^"]+)"/.exec(
        response.headers.get("Content-Disposition") ?? "",
      )?.[1] ?? "matricula-scan.jpg";
    return new File([blob], filename, { type: blob.type });
  }

  static addDocument(
    workspaceId: string,
    input: DocumentInput,
    memberIds: string[],
    originSectionId?: string,
  ) {
    return api.post<DocumentDB>(
      contentPath(workspaceId, `documents`, originSectionId),
      {
        title: input.title,
        description: input.description || null,
        document_date: input.documentDate || null,
        member_ids: memberIds,
      },
    );
  }

  static updateDocument(workspaceId: string, id: string, input: DocumentInput) {
    return api.patch<DocumentDB>(`${base(workspaceId)}/documents/${id}`, {
      title: input.title,
      description: input.description || null,
      document_date: input.documentDate || null,
    });
  }

  /** Stream a picked file into the staging area. Returns the staged upload,
   *  whose id is later attached by `saveDocument`. */
  static stageDocumentUpload(
    workspaceId: string,
    file: File,
    filename: string,
    originSectionId?: string,
  ) {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("filename", filename);
    return api.postForm<DocumentUploadDB>(
      contentPath(workspaceId, `documents/uploads`, originSectionId),
      formData,
      uploadTimeoutMs(file.size),
    );
  }

  /** Create-or-update a document and apply every file change in one atomic
   *  request. `documentId` is client-generated so a create that gets retried
   *  upserts instead of duplicating. */
  static saveDocument(
    workspaceId: string,
    documentId: string,
    payload: DocumentSavePayload,
    originSectionId?: string,
  ) {
    return api.put<DocumentDB>(
      contentPath(workspaceId, `documents/${documentId}`, originSectionId),
      payload,
    );
  }

  static removeDocument(workspaceId: string, id: string) {
    return api.del(`${base(workspaceId)}/documents/${id}`);
  }

  // --- Evidence for person fields -----------------------------------------
  static getCitations(workspaceId: string) {
    return api.get<MemberFieldCitationDB[]>(`${base(workspaceId)}/citations`);
  }

  /** Evidence coverage of the visible people's key facts (Data quality). */
  static getEvidenceCoverage(workspaceId: string) {
    return api.get<EvidenceCoverageDB>(
      `${base(workspaceId)}/citations/coverage`,
    );
  }

  static addCitation(workspaceId: string, input: CitationInput) {
    return api.post<MemberFieldCitationDB>(`${base(workspaceId)}/citations`, {
      member_id: input.memberId,
      field: input.field,
      document_id: input.documentId,
      ...mapCitationAnchorToDB(input),
    });
  }

  static updateCitation(
    workspaceId: string,
    id: string,
    anchor: CitationAnchor,
  ) {
    return api.patch<MemberFieldCitationDB>(
      `${base(workspaceId)}/citations/${id}`,
      mapCitationAnchorToDB(anchor),
    );
  }

  static removeCitation(workspaceId: string, id: string) {
    return api.del(`${base(workspaceId)}/citations/${id}`);
  }

  /** Documents whose title, description or file text match `q` (#1122). */
  static searchDocuments(workspaceId: string, q: string, limit = 20) {
    return api.get<DocumentSearchResultDB>(
      `${base(workspaceId)}/documents/search`,
      { q, limit },
    );
  }

  /** A file's Markdown text, or `null` when it has none yet. */
  static getDocumentFileText(
    workspaceId: string,
    documentId: string,
    fileId: string,
  ) {
    return api.get<DocumentFileTextDB | null>(
      `${base(workspaceId)}/documents/${documentId}/files/${fileId}/text`,
    );
  }

  /** Replace a file's text; an empty text removes it (returns `null`). */
  static saveDocumentFileText(
    workspaceId: string,
    documentId: string,
    fileId: string,
    markdown: string,
  ) {
    return api.put<DocumentFileTextDB | null>(
      `${base(workspaceId)}/documents/${documentId}/files/${fileId}/text`,
      { markdown },
    );
  }

  /** Start an AI transcription of a file with the caller's own provider. */
  static transcribeDocumentFile(
    workspaceId: string,
    documentId: string,
    fileId: string,
  ) {
    return api.post<{ status: string }>(
      `${base(workspaceId)}/documents/${documentId}/files/${fileId}/transcribe`,
    );
  }

  static setDocumentMembers(
    workspaceId: string,
    documentId: string,
    memberIds: string[],
  ) {
    return api.put(`${base(workspaceId)}/documents/${documentId}/members`, {
      member_ids: memberIds,
    });
  }

  static addDocumentFile(
    workspaceId: string,
    documentId: string,
    file: File,
    filename: string,
  ) {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("filename", filename);
    return api.postForm<DocumentFileDB>(
      `${base(workspaceId)}/documents/${documentId}/files`,
      formData,
      uploadTimeoutMs(file.size),
    );
  }

  static addDocumentLink(
    workspaceId: string,
    documentId: string,
    url: string,
    filename: string | null,
  ) {
    return api.post<DocumentFileDB>(
      `${base(workspaceId)}/documents/${documentId}/links`,
      { url, filename },
    );
  }

  static renameDocumentFile(
    workspaceId: string,
    documentId: string,
    fileId: string,
    filename: string,
  ) {
    return api.patch<DocumentFileDB>(
      `${base(workspaceId)}/documents/${documentId}/files/${fileId}`,
      { filename },
    );
  }

  static removeDocumentFile(
    workspaceId: string,
    documentId: string,
    fileId: string,
  ) {
    return api.del(
      `${base(workspaceId)}/documents/${documentId}/files/${fileId}`,
    );
  }

  // --- Diseases ------------------------------------------------------------
  static getDiseases(workspaceId: string) {
    return api.get<DiseaseDB[]>(`${base(workspaceId)}/diseases`);
  }

  static addDisease(
    workspaceId: string,
    id: string,
    memberId: string,
    disease: DiseaseInput,
    originSectionId?: string,
  ) {
    return api.post(contentPath(workspaceId, `diseases`, originSectionId), {
      id,
      member_id: memberId,
      ...mapDiseaseInputToDB(disease),
    });
  }

  static updateDisease(workspaceId: string, id: string, disease: DiseaseInput) {
    return api.patch(
      `${base(workspaceId)}/diseases/${id}`,
      mapDiseaseInputToDB(disease),
    );
  }

  static removeDisease(workspaceId: string, id: string) {
    return api.del(`${base(workspaceId)}/diseases/${id}`);
  }

  // --- Merge preview -------------------------------------------------------
  static previewMerge(sourceA: string, sourceB?: string) {
    return api.post<MergePreviewResult>("/workspaces/merge/preview", {
      source_a: sourceA,
      source_b: sourceB ?? null,
    });
  }

  // --- Activity log ---------------------------------------------------------
  static getActivity(
    workspaceId: string,
    params: {
      offset?: number;
      limit?: number;
      actor?: string;
      action?: string;
      target_type?: string;
    } = {},
  ) {
    return api.get<ActivityPageDB>(`${base(workspaceId)}/activity`, params);
  }

  static clearActivity(workspaceId: string) {
    return api.del(`${base(workspaceId)}/activity`);
  }

  static undoActivity(workspaceId: string, entryId: string) {
    return api.post<ActivityUndoDB>(
      `${base(workspaceId)}/activity/${entryId}/undo`,
    );
  }

  // --- Quality report -------------------------------------------------------
  static getQualityReport(workspaceId: string) {
    return api.get<QualityReport>(`${base(workspaceId)}/quality-report`, {
      include_dismissed: true,
    });
  }

  static dismissQualityIssue(workspaceId: string, issueId: string) {
    return api.post<void>(
      `${base(workspaceId)}/quality-report/issues/${issueId}/dismiss`,
    );
  }

  static restoreQualityIssue(workspaceId: string, issueId: string) {
    return api.del<void>(
      `${base(workspaceId)}/quality-report/issues/${issueId}/dismiss`,
    );
  }

  /** Field conflicts + transfer counts for merging `removeId` into `keepId`
   *  in place (#729), reusing the merge conflict-resolution UI. */
  static getMemberMergePreview(
    workspaceId: string,
    keepId: string,
    removeId: string,
  ) {
    const params = new URLSearchParams({ other: removeId });
    return api.get<MemberMergePreview>(
      `${base(workspaceId)}/members/${keepId}/merge-preview?${params}`,
    );
  }

  /** Merge two members of the same tree in place: `keepId` survives,
   *  `removeId` is deleted after its relations/content are re-pointed. */
  static mergeMembers(workspaceId: string, body: MemberMergeRequest) {
    return api.post<MemberDB>(`${base(workspaceId)}/members/merge`, body);
  }

  // --- Statistics -----------------------------------------------------------
  static getStatistics(workspaceId: string) {
    return api.get<StatisticsReport>(`${base(workspaceId)}/statistics`);
  }

  // --- Storage usage -------------------------------------------------------
  static getStorageUsage(workspaceId: string) {
    return api.get<WorkspaceStorageUsageDB>(`${base(workspaceId)}/storage`);
  }

  // --- Live presence --------------------------------------------------------
  static sendPresence(
    workspaceId: string,
    editingMemberId: string | null,
    signal?: AbortSignal,
  ) {
    return api.post<PresenceRosterDB>(
      `/workspaces/${workspaceId}/presence`,
      {
        editing_member_id: editingMemberId,
      },
      signal,
    );
  }

  static leavePresence(workspaceId: string) {
    return api.del<void>(`/workspaces/${workspaceId}/presence`);
  }

  // --- Sections (#982/#988) -------------------------------------------------
  static getSections(workspaceId: string) {
    return api.get<SectionDB[]>(`${base(workspaceId)}/sections`);
  }

  static previewSection(
    workspaceId: string,
    rootMemberId: string,
    direction: SectionDirection,
  ) {
    return api.get<SectionPreviewDB>(`${base(workspaceId)}/sections/preview`, {
      root_member_id: rootMemberId,
      direction,
    });
  }

  static createSection(workspaceId: string, payload: SectionCreateInput) {
    return api.post<SectionDB>(`${base(workspaceId)}/sections`, payload);
  }

  static updateSection(
    workspaceId: string,
    sectionId: string,
    payload: SectionUpdateInput,
  ) {
    return api.patch<SectionDB>(
      `${base(workspaceId)}/sections/${sectionId}`,
      payload,
    );
  }

  static getSectionDependents(workspaceId: string, sectionId: string) {
    return api.get<SectionDependentsDB>(
      `${base(workspaceId)}/sections/${sectionId}/dependents`,
    );
  }

  static getSectionMembers(workspaceId: string, sectionId: string) {
    return api.get<MemberDB[]>(
      `${base(workspaceId)}/sections/${sectionId}/members`,
    );
  }

  static setSectionMembers(
    workspaceId: string,
    sectionId: string,
    memberIds: string[],
  ) {
    return api.put<void>(`${base(workspaceId)}/sections/${sectionId}/members`, {
      member_ids: memberIds,
    });
  }

  static getSectionSuggestions(workspaceId: string, memberId: string) {
    return api.get<SectionSuggestionDB[]>(
      `${base(workspaceId)}/sections/suggestions`,
      { member_id: memberId },
    );
  }

  static deleteSection(
    workspaceId: string,
    sectionId: string,
    reassignScopeTo?: string,
  ) {
    return api.del<void>(`${base(workspaceId)}/sections/${sectionId}`, {
      reassign_scope_to: reassignScopeTo,
    });
  }

  // --- Saved views (#986, #1013) ---------------------------------------
  static getSavedViews(workspaceId: string) {
    return api.get<SavedViewDB[]>(`${base(workspaceId)}/saved-views`);
  }

  static getSavedView(workspaceId: string, viewId: string) {
    return api.get<SavedViewDB>(`${base(workspaceId)}/saved-views/${viewId}`);
  }

  static updateSavedViewPositions(
    workspaceId: string,
    viewId: string,
    positions: SavedViewDB["positions"],
  ) {
    return api.patch<void>(
      `${base(workspaceId)}/saved-views/${viewId}/positions`,
      positions,
    );
  }

  static createSavedView(workspaceId: string, payload: SavedViewCreateInput) {
    return api.post<SavedViewDB>(`${base(workspaceId)}/saved-views`, payload);
  }

  static updateSavedView(
    workspaceId: string,
    viewId: string,
    payload: SavedViewUpdateInput,
  ) {
    return api.patch<SavedViewDB>(
      `${base(workspaceId)}/saved-views/${viewId}`,
      payload,
    );
  }

  static deleteSavedView(workspaceId: string, viewId: string) {
    return api.del<void>(`${base(workspaceId)}/saved-views/${viewId}`);
  }
}
