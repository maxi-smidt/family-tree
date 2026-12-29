import { filterSavedViewMembers } from "@/utils/savedViewProjection";
import {
  SavedViewDB,
  SavedViewPositionDB,
  ALL_GENERATIONS,
} from "@/types/savedView";
import { contentOriginArgs } from "@/hooks/contentOrigin";
import { create } from "zustand";
import {
  Member,
  MemberDB,
  MemberSearchHitDB,
  MemberUpdate,
  PARENT_RELATION_TYPE,
  Relation,
  RelationDB,
  RelationType,
  mapMemberFromDB,
  WorkspaceSearchResultDB,
} from "@/types/member";
import { mapDiseaseFromDB, DiseaseDB, DiseaseInput } from "@/types/disease";
import { mapMembersFromRows } from "@/utils/memberMapping";
import { isSameData } from "@/utils/isSameData";
import { memberToEdit } from "@/utils/memberEdit";
import { treeProcessorClient } from "@/workers/treeProcessorClient";
import {
  NeighborhoodContinuationDB,
  WorkspaceService,
} from "@/services/WorkspaceService";
import { ApiError } from "@/services/api";
import { generationRowGap } from "@/hooks/useFamilyTreeSettings";
import { activeTreeId, isActiveTree } from "@/hooks/useWorkspaceStore";
import { useEventStore } from "@/hooks/useEventStore";
import { useStorageStore } from "@/hooks/useStorageStore";
import { invalidateDerivedViews } from "@/hooks/invalidateDerivedViews";
import i18n from "@/i18n/i18n";
import { toast } from "sonner";
import {
  applyCollapsedState,
  applyPositionState,
  captureCollapsedState,
  capturePositions,
} from "@/hooks/memberStoreLayout";

const WINDOWED_MODE_THRESHOLD = 2_000;

// Focus and section views show every generation by default; the node budget
// and continuation cursor still bound what one page loads.
const DEFAULT_NEIGHBORHOOD_DEPTH = ALL_GENERATIONS;

// Ceiling on how many members inline expansion (#989) may accumulate on the
// canvas across repeated "expand"/"load more" actions, mirroring the
// backend's own per-page ceiling (MAX_NEIGHBORHOOD_NODES). Beyond this the
// user must reset the view rather than grow it further — the canvas cannot
// accumulate an unbounded number of nodes by accident.
export const EXPANSION_NODE_BUDGET = 1_500;

// Merge a fetched page of raw rows/relations into the accumulated windowed
// dataset, keyed by identity so repeated/overlapping pages (a retried
// request, an overlapping cursor page) never duplicate a member or relation.
// The freshest copy of a row wins.
function mergeMemberRows(
  existing: MemberDB[],
  incoming: MemberDB[],
): MemberDB[] {
  const byId = new Map(existing.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()];
}

function mergeRelations(
  existing: RelationDB[],
  incoming: RelationDB[],
): RelationDB[] {
  const key = (r: RelationDB) =>
    `${r.from_member_id}␟${r.to_member_id}␟${r.relation_type}`;
  const byKey = new Map(existing.map((r) => [key(r), r]));
  for (const r of incoming) byKey.set(key(r), r);
  return [...byKey.values()];
}

// Enforce EXPANSION_NODE_BUDGET on the merged buffer itself, not just on the
// *next* call's guard — a single page can add up to the backend's own
// per-page ceiling regardless of how much is already accumulated, so without
// this a merge can overshoot the advertised cap before it is ever checked
// again. `mergeMemberRows` preserves already-accumulated rows' relative
// order (a Map.set on an existing key never moves it), so slicing keeps
// every already-validated member and only drops the tail of newly-added
// ones that would exceed the budget.
function capNeighborhoodBuffer(
  rows: MemberDB[],
  relations: RelationDB[],
  limit: number,
): { rows: MemberDB[]; relations: RelationDB[] } {
  if (rows.length <= limit) return { rows, relations };
  const cappedRows = rows.slice(0, limit);
  const keptIds = new Set(cappedRows.map((m) => m.id));
  const cappedRelations = relations.filter(
    (r) => keptIds.has(r.from_member_id) && keptIds.has(r.to_member_id),
  );
  return { rows: cappedRows, relations: cappedRelations };
}

// Bumped on every refreshMembers() call so a slower earlier fetch (e.g. a
// focus change superseded by another before it returns) cannot overwrite the
// members a later call already committed.
let memberRefreshVersion = 0;

// Refreshes and saves that are running, and how many ever started.
let trafficRunning = 0;
let trafficStarted = 0;

/**
 * Mark a refresh or save as running until the returned function is called,
 * which tells whether another one ran at any time in between. If so, the store
 * may hold data read before this save and needs a refresh.
 */
function trackTraffic(): () => boolean {
  const alreadyRunning = trafficRunning > 0;
  const started = ++trafficStarted;
  trafficRunning++;
  return () => {
    trafficRunning--;
    return alreadyRunning || trafficStarted !== started;
  };
}

// Changes that reach beyond the saved row: which parent fills which slot
// depends on the parent's gender, and a moved person may carry a saved view's
// position.
const REFRESH_KEYS: (keyof MemberUpdate)[] = [
  "gender",
  "paternalParentId",
  "maternalParentId",
  "positionX",
  "positionY",
];

// New-member creation still has its own relationship setup flow. Existing
// member edits use the atomic member PATCH endpoint instead.
async function syncVitalEventAfterCreate(
  memberId: string,
  eventType: "birth" | "death",
  date: string,
  location: string | null,
  originArgs: [] | [string],
) {
  const { events, addEvent, updateEvent } = useEventStore.getState();
  const existing = events.find(
    (event) =>
      event.eventType === eventType && event.linkedMemberIds.includes(memberId),
  );
  if (!existing) {
    await addEvent([memberId], { eventType, date, location }, [], originArgs);
  } else if (existing.date !== date) {
    await updateEvent(
      existing.id,
      {
        eventType,
        date,
        location: existing.location,
        description: existing.description,
      },
      [memberId],
    );
  }
}

export interface HistoryEntry {
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

const MAX_HISTORY = 50;

const groupHistoryEntries = (entries: HistoryEntry[]): HistoryEntry => ({
  undo: async () => {
    for (const e of [...entries].reverse()) await e.undo();
  },
  redo: async () => {
    for (const e of entries) await e.redo();
  },
});

/** The relations a person object carries itself, parents first. */
function ownRelations(member: Member): Relation[] {
  const parents = [
    member.parents.paternalParent,
    member.parents.maternalParent,
  ].filter((id): id is string => Boolean(id));
  return [
    ...parents.map((toMemberId) => ({
      fromMemberId: member.id,
      toMemberId,
      relationType: PARENT_RELATION_TYPE,
    })),
    ...(member.relations ?? [])
      .filter(
        (r) =>
          r.relationType !== PARENT_RELATION_TYPE ||
          !parents.includes(r.toMemberId),
      )
      .map((r) => ({ ...r, fromMemberId: member.id })),
  ];
}

async function deleteRelations(workspaceId: string, relations: Relation[]) {
  for (const r of relations) {
    await WorkspaceService.removeRelation(
      workspaceId,
      r.fromMemberId,
      r.toMemberId,
      r.relationType,
    );
  }
}

/** Create all of `relations`, or none of them when one fails. */
async function createRelations(workspaceId: string, relations: Relation[]) {
  const created: Relation[] = [];
  try {
    for (const r of relations) {
      await WorkspaceService.addRelation(
        workspaceId,
        r.fromMemberId,
        r.toMemberId,
        r.relationType,
      );
      created.push(r);
    }
  } catch (error) {
    await deleteRelations(workspaceId, created).catch(() => {});
    throw error;
  }
}

const MEMBER_DELETE_GRACE_MS = 8000;

interface PendingMemberDeletion {
  workspaceId: string;
  member: Member;
  originalIndex: number;
  timeoutId: ReturnType<typeof setTimeout>;
  toastId?: string | number;
  status: "pending" | "committing";
}

const pendingMemberDeletions = new Map<string, PendingMemberDeletion>();

function pendingDeletionKey(workspaceId: string, memberId: string) {
  return `${workspaceId}:${memberId}`;
}

function restorePendingMember(pending: PendingMemberDeletion) {
  if (!isActiveTree(pending.workspaceId)) return;

  useMemberStore.setState((state) => {
    if (state.members.some((member) => member.id === pending.member.id)) {
      return {};
    }

    const members = [...state.members];
    members.splice(
      Math.min(pending.originalIndex, members.length),
      0,
      pending.member,
    );
    return { members };
  });
}

function undoPendingMemberDeletion(key: string) {
  const pending = pendingMemberDeletions.get(key);
  if (!pending || pending.status !== "pending") return;

  clearTimeout(pending.timeoutId);
  pendingMemberDeletions.delete(key);
  if (pending.toastId !== undefined) {
    toast.dismiss(pending.toastId);
  }
  restorePendingMember(pending);
}

async function commitPendingMemberDeletion(key: string) {
  const pending = pendingMemberDeletions.get(key);
  if (!pending || pending.status !== "pending") return;

  pending.status = "committing";
  if (pending.toastId !== undefined) {
    toast.dismiss(pending.toastId);
  }
  try {
    await WorkspaceService.removeMember(pending.workspaceId, pending.member.id);
  } catch {
    pendingMemberDeletions.delete(key);
    restorePendingMember(pending);
    toast.error(i18n.t("hooks.member-store.delete-error"));
    return;
  }

  pendingMemberDeletions.delete(key);
  if (isActiveTree(pending.workspaceId)) {
    await refreshAfterOptimisticFailure(
      useMemberStore.getState().refreshMembers,
      pending.workspaceId,
    );
    invalidateDerivedViews();
  }
}

// Drop any member with a pending optimistic deletion for this tree.
function filterPendingDeletions(
  members: Member[],
  workspaceId: string,
): Member[] {
  return members.filter(
    (member) =>
      !pendingMemberDeletions.has(pendingDeletionKey(workspaceId, member.id)),
  );
}

// A public link that hides living people sends them without a name.
function nameHiddenRows(rows: MemberDB[]): MemberDB[] {
  return rows.map((row) =>
    row.hidden
      ? { ...row, firstName: i18n.t("tree-view.node.living"), lastName: "" }
      : row,
  );
}

// Synchronously map raw rows into Member[], dropping any member with a pending
// optimistic deletion. Used for bounded datasets (windowed neighborhood loads),
// where the synchronous map is cheap. For potentially large full loads use
// buildAppMembersOffThread instead.
function buildAppMembers(
  memberRows: MemberDB[],
  relations: RelationDB[],
  workspaceId: string,
): Member[] {
  return filterPendingDeletions(
    mapMembersFromRows(nameHiddenRows(memberRows), relations),
    workspaceId,
  );
}

// Like buildAppMembers, but maps potentially large row sets off the main thread
// via the tree-processor worker (falling back to synchronous mapping if it is
// unavailable). Used by the non-windowed full-load paths where the row count can
// be sizeable. Because it awaits the worker, callers MUST re-check isActiveTree
// after it resolves before committing the result to the store.
async function buildAppMembersOffThread(
  memberRows: MemberDB[],
  relations: RelationDB[],
  workspaceId: string,
): Promise<Member[]> {
  const rows = nameHiddenRows(memberRows);
  let mapped: Member[];
  try {
    mapped = await treeProcessorClient.parseMembers(
      workspaceId,
      rows,
      relations,
    );
  } catch {
    mapped = mapMembersFromRows(rows, relations);
  }
  return filterPendingDeletions(mapped, workspaceId);
}

// Keep the object of everyone a refresh did not change. The canvas and lists
// re-render a person when their object changes, so this limits a refresh after
// one edit to the people it touched.
function keepUnchanged(members: Member[], previous: Member[]): Member[] {
  const previousById = new Map(previous.map((m) => [m.id, m]));
  let changed = members.length !== previous.length;
  const result = members.map((member, index) => {
    const known = previousById.get(member.id);
    const kept = known && isSameData(known, member) ? known : member;
    if (kept !== previous[index]) changed = true;
    return kept;
  });
  return changed ? result : previous;
}

// List and neighborhood rows omit the detail-only fields. Carry over what was
// already loaded, so a refresh never turns a person's notes into "no notes".
// The refreshed detail is still due: `detailLoadedIds` is reset separately.
function keepLoadedDetail(members: Member[], previous: Member[]): Member[] {
  const detailed = new Map(
    previous.filter((m) => m.hasDetail).map((m) => [m.id, m]),
  );
  return keepUnchanged(
    detailed.size === 0
      ? members
      : members.map((member) => {
          const known = detailed.get(member.id);
          return known
            ? {
                ...member,
                additionalData: known.additionalData,
                adopted: known.adopted,
                diseases: known.diseases,
                hasDetail: true,
              }
            : member;
        }),
    previous,
  );
}

// Apply the row a member update returned. It carries no relations or diseases,
// and positions may be overlaid by a saved view, so those stay.
function mergeSavedRow(member: Member, row: MemberDB): Member {
  return {
    ...member,
    ...mapMemberFromDB(row),
    parents: member.parents,
    relations: member.relations,
    diseases: member.diseases,
    position: member.position,
    hasDetail: member.hasDetail,
  };
}

const DETAIL_ONLY_KEYS: (keyof MemberUpdate)[] = ["additionalData", "adopted"];

// Order detail responses: a slower, older response must not replace a newer
// one, and one read before a save finished must not replace the saved values.
let detailRequestSeq = 0;
const appliedDetailRequests = new Map<string, number>();
const memberWriteCounts = new Map<string, number>();

async function refreshAfterOptimisticFailure(
  refreshMembers: (workspaceId?: string) => Promise<void>,
  workspaceId: string,
) {
  try {
    await refreshMembers(workspaceId);
  } catch (error) {
    console.error("Failed to refresh members after optimistic write:", error);
    toast.error(i18n.t("hooks.member-store.refresh-error"));
  }
}

/** A canvas with its own positions: the workspace, or one of its saved views. */
export interface CanvasLayout {
  workspaceId: string;
  savedViewId: string | null;
}

/** The canvas open right now, or null when no workspace is open. */
export function currentCanvasLayout(): CanvasLayout | null {
  const workspaceId = activeTreeId();
  return workspaceId
    ? { workspaceId, savedViewId: useMemberStore.getState().activeSavedViewId }
    : null;
}

interface MemberState {
  members: Member[];
  /** The people could not be loaded, so an empty list doesn't mean there are
   *  none. */
  loadFailed: boolean;
  /** Members whose details are up to date; reset by every refresh. */
  detailLoadedIds: Set<string>;
  /** Bumped by every refresh, so an open sheet knows to reload its details. */
  detailEpoch: number;
  windowed: boolean;
  focusRootId: string | null;
  // The person whose branch the user chose to look at ("Show only this
  // branch"). Unlike `focusRootId` it stays null when a large workspace, a
  // section or a saved view picked its own root.
  branchRootId: string | null;
  // Section scope (#982/#988) the windowed neighborhood is currently
  // restricted to, or null for the whole workspace. Set by `focusSection`.
  focusSectionIds: string[] | null;
  // True between a focus/scope change starting (setFocusRoot/focusSection/
  // exitFocus) and its refetch settling. `focusRootId` briefly holds a
  // transitional value (e.g. null while a section's default root resolves)
  // during that window — consumers that push browser history entries key off
  // this flag so they record the settled transition once, not each
  // intermediate value.
  focusPending: boolean;
  windowedForTreeId: string | null;
  // The workspace last loaded in full, if it is small enough to be. Refreshing
  // it skips the size probe: the probe can return most of the tree itself,
  // only for the full load to fetch it all again.
  fullyLoadedForTreeId: string | null;
  neighborhoodUp: number;
  neighborhoodDown: number;
  neighborhoodPartners: boolean;
  activeSavedViewId: string | null;
  savedViewPositions: SavedViewPositionDB[];
  savedViewFilters: Record<string, unknown>;
  neighborhoodTruncated: boolean;
  totalMemberCount: number;
  // Raw rows/relations accumulated across inline expansion pages (#989) for
  // the current windowed session — the source `refreshMembers`/`expand*`
  // rebuild `members` from, so a later page can be merged in without losing
  // parent-gender context for members fetched on an earlier page.
  neighborhoodMemberRows: MemberDB[];
  neighborhoodRelations: RelationDB[];
  // Cursor continuing the current windowed query where the last page left
  // off, or null once there is nothing more to load.
  neighborhoodCursor: string | null;
  continuations: NeighborhoodContinuationDB[];
  // One-shot request to center/highlight a member once it is present in
  // `members` — set when following a member→tree link so the view lands on
  // the target member. Consumed and cleared by the canvas.
  pendingLocateMemberId: string | null;
  setPendingLocateMemberId: (id: string | null) => void;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  _pushHistory: (entry: HistoryEntry) => void;
  // Move a person who was just created with the undo step `creation`, keeping
  // both as that one step.
  placeNewMember: (
    position: { id: string; x: number; y: number },
    creation?: HistoryEntry,
  ) => Promise<void>;
  // Run several history-recording actions as one undo step; resolves to the
  // combined entry, or null when nothing was recorded.
  runHistoryGroup: (fn: () => Promise<void>) => Promise<HistoryEntry | null>;
  // Undo `entry` only if it is still the latest step (e.g. a toast's Undo).
  undoEntry: (entry: HistoryEntry) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  searchMembers: (
    workspaceId: string,
    query: string,
    limit?: number,
  ) => Promise<MemberDB[]>;
  searchOtherTrees: (
    query: string,
    excludeWorkspaceId?: string,
    perTreeLimit?: number,
    limit?: number,
  ) => Promise<MemberSearchHitDB[]>;
  searchWorkspace: (
    workspaceId: string,
    query: string,
    limit?: number,
    cursor?: string,
  ) => Promise<WorkspaceSearchResultDB>;
  refreshMembers: (workspaceId?: string) => Promise<void>;
  _loadMembers: (workspaceId: string | undefined) => Promise<void>;
  setFocusRoot: (rootId: string) => Promise<void>;
  applySavedView: (view: SavedViewDB) => Promise<void>;
  setNeighborhoodDepth: (up: number, down: number) => Promise<void>;
  // Restrict the windowed neighborhood to one section (#989); pass null to
  // return to the whole-workspace default (same as `exitFocus`, kept
  // separate for the "back to explore" call sites' intent).
  focusSection: (sectionId: string | null) => Promise<void>;
  // Drop any focus root/section scope and return to the workspace's default
  // view (full load or an unscoped windowed neighborhood, whichever the
  // workspace size calls for).
  exitFocus: () => Promise<void>;
  // Fetch the next page of the current windowed query via its continuation
  // cursor and merge it in. No-op with nothing left to load, or once
  // EXPANSION_NODE_BUDGET is reached.
  loadMoreNeighborhood: () => Promise<void>;
  // Explicit reset path (#989 hardening): drop every merged expansion page
  // and refetch a fresh, budget-sized window around the current focus.
  resetNeighborhood: () => Promise<void>;
  /** Load the detail-only fields; resolves to undefined when that failed. */
  fetchMemberDetail: (
    id: string,
    force?: boolean,
  ) => Promise<Member | undefined>;
  clear: () => void;
  /** Create a person together with their relations, as one undo step. */
  addMember: (member: Member, links?: Relation[]) => Promise<void>;
  removeMember: (id: string) => Promise<void>;
  updateMemberPartial: (
    id: string,
    changes: MemberUpdate,
    workspaceId?: string,
  ) => Promise<MemberDB | undefined>;
  batchSetCollapsed: (
    updates: { id: string; isCollapsed: boolean }[],
  ) => Promise<void>;
  isLayouting: boolean;
  /** Save where people stand. `layout` names the canvas they were moved on
   *  when that may not be the open one anymore. */
  persistPositions: (
    positions: { id: string; x: number; y: number }[],
    layout?: CanvasLayout,
  ) => Promise<void>;
  updateLayout: () => Promise<void>;
  addRelation: (
    fromId: string,
    toId: string,
    type: RelationType,
  ) => Promise<void>;
  /** Add several relations at once, as one undo step. */
  addRelations: (relations: Relation[]) => Promise<void>;
  removeRelation: (
    fromId: string,
    toId: string,
    type: RelationType,
  ) => Promise<void>;
  removeRelationBidirectional: (
    idA: string,
    idB: string,
    type: RelationType,
  ) => Promise<void>;
  addDisease: (memberId: string, disease: DiseaseInput) => Promise<void>;
  updateDisease: (
    memberId: string,
    diseaseId: string,
    disease: DiseaseInput,
  ) => Promise<void>;
  removeDisease: (memberId: string, diseaseId: string) => Promise<void>;
}

export const useMemberStore = create<MemberState>((set, get) => ({
  members: [],
  loadFailed: false,
  detailLoadedIds: new Set<string>(),
  detailEpoch: 0,
  windowed: false,
  focusRootId: null,
  branchRootId: null,
  focusSectionIds: null,
  focusPending: false,
  windowedForTreeId: null,
  fullyLoadedForTreeId: null,
  neighborhoodUp: DEFAULT_NEIGHBORHOOD_DEPTH,
  neighborhoodDown: DEFAULT_NEIGHBORHOOD_DEPTH,
  neighborhoodPartners: true,
  activeSavedViewId: null,
  savedViewPositions: [],
  savedViewFilters: {},
  neighborhoodMemberRows: [],
  neighborhoodRelations: [],
  neighborhoodCursor: null,
  continuations: [],
  neighborhoodTruncated: false,
  totalMemberCount: 0,
  pendingLocateMemberId: null,
  setPendingLocateMemberId: (id: string | null) =>
    set({ pendingLocateMemberId: id }),
  isLayouting: false,
  undoStack: [],
  redoStack: [],

  _pushHistory: (entry) => {
    const { undoStack } = get();
    set({
      undoStack: [...undoStack.slice(-(MAX_HISTORY - 1)), entry],
      redoStack: [],
    });
  },

  runHistoryGroup: async (fn) => {
    const before = new Set(get().undoStack);
    try {
      await fn();
    } finally {
      // Fold whatever fn recorded — even if it failed part-way — into one step.
      const { undoStack } = get();
      const added = undoStack.filter((e) => !before.has(e));
      if (added.length > 1) {
        set({
          undoStack: [
            ...undoStack.filter((e) => before.has(e)),
            groupHistoryEntries(added),
          ],
        });
      }
    }
    const { undoStack } = get();
    const last = undoStack[undoStack.length - 1];
    return last && !before.has(last) ? last : null;
  },

  placeNewMember: async (position, creation) => {
    const move = await get().runHistoryGroup(() =>
      get().persistPositions([position]),
    );
    const { undoStack } = get();
    if (!move || !creation || undoStack[undoStack.length - 2] !== creation)
      return;
    set({
      undoStack: [
        ...undoStack.slice(0, -2),
        {
          // Undoing removes the person, so there is nothing to move back.
          undo: creation.undo,
          redo: async () => {
            await creation.redo();
            await move.redo();
          },
        },
      ],
    });
  },

  undoEntry: async (entry) => {
    const { undoStack } = get();
    if (undoStack[undoStack.length - 1] !== entry) return;
    await get().undo();
  },

  searchMembers: (workspaceId, query, limit) =>
    WorkspaceService.searchMembers(workspaceId, query, limit),

  searchOtherTrees: (query, excludeWorkspaceId, perTreeLimit, limit) =>
    WorkspaceService.searchOtherTrees(
      query,
      excludeWorkspaceId,
      perTreeLimit,
      limit,
    ),

  searchWorkspace: (workspaceId, query, limit, cursor) =>
    WorkspaceService.searchWorkspace(workspaceId, query, limit, cursor),

  undo: async () => {
    const { undoStack } = get();
    if (undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1];
    set({ undoStack: undoStack.slice(0, -1) });
    try {
      await entry.undo();
      set((s) => ({ redoStack: [...s.redoStack, entry] }));
      invalidateDerivedViews();
    } catch (e) {
      set((s) => ({ undoStack: [...s.undoStack, entry] }));
      throw e;
    }
  },

  redo: async () => {
    const { redoStack } = get();
    if (redoStack.length === 0) return;
    const entry = redoStack[redoStack.length - 1];
    set({ redoStack: redoStack.slice(0, -1) });
    try {
      await entry.redo();
      set((s) => ({ undoStack: [...s.undoStack, entry] }));
      invalidateDerivedViews();
    } catch (e) {
      set((s) => ({ redoStack: [...s.redoStack, entry] }));
      throw e;
    }
  },

  refreshMembers: async (workspaceId = activeTreeId()) => {
    const finished = trackTraffic();
    try {
      await get()._loadMembers(workspaceId);
    } finally {
      finished();
    }
  },

  _loadMembers: async (workspaceId) => {
    // A save can end after its workspace was left. Counting its reload would
    // make the load of the workspace open now look outdated.
    if (workspaceId && !isActiveTree(workspaceId)) return;
    const version = ++memberRefreshVersion;
    const stale = () =>
      !isActiveTree(workspaceId) || version !== memberRefreshVersion;
    // What is on screen stays. Without anything to keep, or when the user
    // just asked for another part of the tree, that needs saying.
    const reportFailure = () => {
      if (stale()) return;
      if (get().members.length === 0) set({ loadFailed: true });
      else if (get().focusPending) toast.error(i18n.t("common.load-error"));
    };

    if (!workspaceId) {
      set({
        members: [],
        detailLoadedIds: new Set<string>(),
        windowed: false,
        focusRootId: null,
        branchRootId: null,
      });
      return;
    }

    const {
      windowed,
      focusRootId,
      focusSectionIds,
      windowedForTreeId,
      neighborhoodUp,
      neighborhoodDown,
      neighborhoodPartners,
    } = get();

    // Windowed state is scoped to the tree it was created for. When switching
    // to a different tree, fall through to the full-load path so stale
    // focusRootIds from the previous tree don't poison the new load.
    const isWindowed = windowed && windowedForTreeId === workspaceId;

    if (isWindowed) {
      try {
        const nb = await WorkspaceService.getNeighborhood(
          workspaceId,
          focusRootId ?? undefined,
          neighborhoodUp,
          neighborhoodDown,
          neighborhoodPartners,
          focusSectionIds ?? undefined,
        );
        if (stale()) return;
        // A fresh baseline page — start the accumulated expansion buffers
        // over rather than merging, so nodes revoked or moved out of scope
        // since the last fetch don't linger from an earlier merge.
        set({
          loadFailed: false,
          members: applyPositionState(
            filterSavedViewMembers(
              keepLoadedDetail(
                buildAppMembers(nb.members, nb.relations, workspaceId),
                get().members,
              ),
              get().savedViewFilters,
            ),
            get().savedViewPositions.map((p) => ({
              id: p.node_id,
              x: p.position_x,
              y: p.position_y,
            })),
          ),
          neighborhoodMemberRows: nb.members,
          neighborhoodRelations: nb.relations,
          neighborhoodCursor: nb.next_cursor ?? null,
          continuations: nb.continuations ?? [],
          detailLoadedIds: new Set<string>(),
          detailEpoch: get().detailEpoch + 1,
          focusRootId: nb.root_id || null,
          neighborhoodTruncated: nb.truncated,
          totalMemberCount: nb.total_member_count,
        });
      } catch {
        reportFailure();
      }
      return;
    }

    // Clear any stale windowed state from a different tree before the full load.
    if (windowed && windowedForTreeId !== workspaceId) {
      set({
        windowed: false,
        focusRootId: null,
        branchRootId: null,
        focusSectionIds: null,
        windowedForTreeId: null,
        fullyLoadedForTreeId: null,
        neighborhoodMemberRows: [],
        neighborhoodRelations: [],
        neighborhoodCursor: null,
        continuations: [],
      });
    }

    // Ask the bounded endpoint first — its total_member_count comes from an
    // indexed count query, not a full scan — so a large workspace is never
    // fetched in full just to discover it is large.
    if (get().fullyLoadedForTreeId !== workspaceId) {
      try {
        const nb = await WorkspaceService.getNeighborhood(
          workspaceId,
          undefined,
          neighborhoodUp,
          neighborhoodDown,
        );
        if (stale()) return;
        if (nb.total_member_count > WINDOWED_MODE_THRESHOLD) {
          set({
            windowed: true,
            windowedForTreeId: workspaceId,
            loadFailed: false,
            members: applyPositionState(
              filterSavedViewMembers(
                keepLoadedDetail(
                  buildAppMembers(nb.members, nb.relations, workspaceId),
                  get().members,
                ),
                get().savedViewFilters,
              ),
              get().savedViewPositions.map((p) => ({
                id: p.node_id,
                x: p.position_x,
                y: p.position_y,
              })),
            ),
            neighborhoodMemberRows: nb.members,
            neighborhoodRelations: nb.relations,
            neighborhoodCursor: nb.next_cursor ?? null,
            continuations: nb.continuations ?? [],
            detailLoadedIds: new Set<string>(),
            detailEpoch: get().detailEpoch + 1,
            focusRootId: nb.root_id || null,
            neighborhoodTruncated: nb.truncated,
            totalMemberCount: nb.total_member_count,
          });
          return;
        }
      } catch {
        // Probe failed — fall through to the full load below, unless a newer
        // call has already superseded this one (no point starting an
        // O(workspace) fetch whose result would just be discarded).
        if (stale()) return;
      }
    }

    // Small/medium workspace (or the probe above didn't resolve): full load,
    // mapped off the main thread (worker) so the UI never blocks.
    const [membersResult, relationsResult] = await Promise.allSettled([
      WorkspaceService.getMembers(workspaceId, true),
      WorkspaceService.getRelations(workspaceId),
    ]);

    if (
      membersResult.status === "rejected" ||
      relationsResult.status === "rejected"
    ) {
      reportFailure();
      return;
    }

    if (stale()) return;

    const memberRows = membersResult.value;
    const relations = relationsResult.value;

    const appMembers = await buildAppMembersOffThread(
      memberRows,
      relations,
      workspaceId,
    );
    if (stale()) return;
    // A tree that grew past the threshold is probed, and windowed, next time.
    set({
      fullyLoadedForTreeId:
        memberRows.length <= WINDOWED_MODE_THRESHOLD ? workspaceId : null,
      windowed: false,
      windowedForTreeId: null,
      loadFailed: false,
      members: keepLoadedDetail(appMembers, get().members),
      neighborhoodMemberRows: [],
      neighborhoodRelations: [],
      neighborhoodCursor: null,
      continuations: [],
      detailLoadedIds: new Set<string>(),
      detailEpoch: get().detailEpoch + 1,
      totalMemberCount: memberRows.length,
    });
  },

  applySavedView: async (view) => {
    const workspaceId = activeTreeId();
    if (workspaceId !== view.workspace_id) return;
    set({
      focusPending: true,
      windowed: true,
      windowedForTreeId: workspaceId,
      focusRootId: view.focus_member_id,
      branchRootId: null,
      focusSectionIds: view.section_ids.length ? view.section_ids : null,
      neighborhoodUp: view.ancestor_depth,
      neighborhoodDown: view.descendant_depth,
      neighborhoodPartners: view.include_partners,
      activeSavedViewId: view.id,
      savedViewPositions: view.positions,
      savedViewFilters: view.filters,
    });
    await get().refreshMembers(workspaceId);
    set({ focusPending: false });
  },

  setFocusRoot: async (rootId: string) => {
    const workspaceId = activeTreeId();
    set({
      activeSavedViewId: null,
      savedViewPositions: [],
      savedViewFilters: {},
      neighborhoodUp: DEFAULT_NEIGHBORHOOD_DEPTH,
      neighborhoodDown: DEFAULT_NEIGHBORHOOD_DEPTH,
      neighborhoodPartners: true,
      focusPending: true,
      windowed: true,
      focusRootId: rootId,
      branchRootId: rootId,
      focusSectionIds: null,
      windowedForTreeId: workspaceId ?? null,
    });
    await get().refreshMembers();
    set({ focusPending: false });
  },

  focusSection: async (sectionId: string | null) => {
    const workspaceId = activeTreeId();
    set({
      activeSavedViewId: null,
      savedViewPositions: [],
      savedViewFilters: {},
      neighborhoodUp: DEFAULT_NEIGHBORHOOD_DEPTH,
      neighborhoodDown: DEFAULT_NEIGHBORHOOD_DEPTH,
      neighborhoodPartners: true,
      focusPending: true,
      windowed: true,
      // The default root within the section is resolved by the fetch below
      // (null here is transitional, not a settled focus) — `focusPending`
      // keeps consumers like browser-history push from treating it as one.
      focusRootId: null,
      branchRootId: null,
      focusSectionIds: sectionId ? [sectionId] : null,
      windowedForTreeId: workspaceId ?? null,
    });
    await get().refreshMembers();
    set({ focusPending: false });
  },

  exitFocus: async () => {
    set({
      activeSavedViewId: null,
      savedViewPositions: [],
      savedViewFilters: {},
      neighborhoodUp: DEFAULT_NEIGHBORHOOD_DEPTH,
      neighborhoodDown: DEFAULT_NEIGHBORHOOD_DEPTH,
      neighborhoodPartners: true,
      focusPending: true,
      windowed: false,
      focusRootId: null,
      branchRootId: null,
      focusSectionIds: null,
      windowedForTreeId: null,
      neighborhoodMemberRows: [],
      neighborhoodRelations: [],
      neighborhoodCursor: null,
      continuations: [],
    });
    await get().refreshMembers();
    set({ focusPending: false });
  },

  setNeighborhoodDepth: async (up: number, down: number) => {
    set({ neighborhoodUp: up, neighborhoodDown: down });
    await get().refreshMembers();
  },

  loadMoreNeighborhood: async () => {
    const workspaceId = activeTreeId();
    const {
      neighborhoodCursor,
      neighborhoodMemberRows,
      neighborhoodRelations,
      focusRootId,
      focusSectionIds,
      neighborhoodUp,
      neighborhoodDown,
      neighborhoodPartners,
    } = get();
    if (!workspaceId || !neighborhoodCursor) return;
    if (neighborhoodMemberRows.length >= EXPANSION_NODE_BUDGET) return;

    const version = ++memberRefreshVersion;
    const stale = () =>
      !isActiveTree(workspaceId) || version !== memberRefreshVersion;

    try {
      const nb = await WorkspaceService.getNeighborhood(
        workspaceId,
        focusRootId ?? undefined,
        neighborhoodUp,
        neighborhoodDown,
        neighborhoodPartners,
        focusSectionIds ?? undefined,
        undefined,
        neighborhoodCursor,
      );
      if (stale()) return;
      const { rows: mergedRows, relations: mergedRelations } =
        capNeighborhoodBuffer(
          mergeMemberRows(neighborhoodMemberRows, nb.members),
          mergeRelations(neighborhoodRelations, nb.relations),
          EXPANSION_NODE_BUDGET,
        );
      // Members keep their stored positions (plus the saved view's overlay),
      // exactly like the first page — loading more never re-runs the
      // auto-layout over people already placed (#1167).
      set({
        neighborhoodMemberRows: mergedRows,
        neighborhoodRelations: mergedRelations,
        members: applyPositionState(
          filterSavedViewMembers(
            keepLoadedDetail(
              buildAppMembers(mergedRows, mergedRelations, workspaceId),
              get().members,
            ),
            get().savedViewFilters,
          ),
          get().savedViewPositions.map((p) => ({
            id: p.node_id,
            x: p.position_x,
            y: p.position_y,
          })),
        ),
        totalMemberCount: nb.total_member_count,
        neighborhoodCursor: nb.next_cursor ?? null,
        continuations: nb.continuations ?? [],
      });
    } catch (error) {
      if (!isActiveTree(workspaceId)) return;
      if (error instanceof ApiError && error.status === 409) {
        // The graph (or the caller's access to it) moved on since this
        // cursor was minted — drop it instead of retrying with an offset
        // that may no longer mean the same thing. An explicit reset or a
        // fresh focus change restarts the traversal from scratch.
        set({ neighborhoodCursor: null, continuations: [] });
        toast.error(i18n.t("tree-view.continuation.stale-error"));
      }
    }
  },

  resetNeighborhood: async () => {
    set({
      neighborhoodMemberRows: [],
      neighborhoodRelations: [],
      neighborhoodCursor: null,
      continuations: [],
    });
    await get().refreshMembers();
  },

  fetchMemberDetail: async (id: string, force = false) => {
    const workspaceId = activeTreeId();
    if (!workspaceId) return undefined;

    // Cache hit: skip network round-trip when detail is already loaded and not forced
    if (!force && get().detailLoadedIds.has(id)) {
      return get().members.find((m) => m.id === id);
    }

    const request = ++detailRequestSeq;
    const epoch = get().detailEpoch;
    const writeKey = pendingDeletionKey(workspaceId, id);
    let detailRow: MemberDB;
    let diseases: DiseaseDB[] | null;
    let writes: number | undefined;

    do {
      writes = memberWriteCounts.get(writeKey);
      const [detailResult, diseasesResult] = await Promise.allSettled([
        WorkspaceService.getMember(workspaceId, id),
        WorkspaceService.getDiseases(workspaceId),
      ]);
      if (detailResult.status === "rejected" || !isActiveTree(workspaceId)) {
        return undefined;
      }
      detailRow = detailResult.value;
      diseases =
        diseasesResult.status === "fulfilled" ? diseasesResult.value : null;
      // A save finished meanwhile: this may be the version from before it.
    } while (writes !== memberWriteCounts.get(writeKey));

    const memberDiseases = diseases
      ?.filter((d) => d.member_id === id)
      .map(mapDiseaseFromDB);

    // Merge detail fields into the existing store member (preserve relations/parents/position)
    const existing = get().members.find((m) => m.id === id);
    if (!existing) return undefined;
    if ((appliedDetailRequests.get(writeKey) ?? 0) > request) return existing;
    appliedDetailRequests.set(writeKey, request);

    const merged: Member = {
      ...existing,
      hasDetail: true,
      adopted: !!detailRow.adopted,
      additionalData: detailRow.additionalData ?? null,
      birthplace: detailRow.birthplace ?? null,
      hometown: detailRow.hometown ?? null,
      cemetery: detailRow.cemetery ?? null,
      placesLived: detailRow.placesLived
        ? (() => {
            try {
              const parsed = JSON.parse(detailRow.placesLived);
              return Array.isArray(parsed) ? parsed : [];
            } catch {
              return [];
            }
          })()
        : [],
      diseases: memberDiseases ?? existing.diseases ?? [],
    };

    set((state) => ({
      members: state.members.map((m) => (m.id === id ? merged : m)),
      // A refresh since the request started asks for newer details again.
      ...(state.detailEpoch === epoch && {
        detailLoadedIds: new Set([...state.detailLoadedIds, id]),
      }),
    }));

    return merged;
  },

  clear: () =>
    set({
      activeSavedViewId: null,
      savedViewPositions: [],
      savedViewFilters: {},
      neighborhoodUp: DEFAULT_NEIGHBORHOOD_DEPTH,
      neighborhoodDown: DEFAULT_NEIGHBORHOOD_DEPTH,
      neighborhoodPartners: true,
      members: [],
      loadFailed: false,
      detailLoadedIds: new Set<string>(),
      windowed: false,
      focusRootId: null,
      branchRootId: null,
      focusSectionIds: null,
      focusPending: false,
      windowedForTreeId: null,
      neighborhoodMemberRows: [],
      neighborhoodRelations: [],
      neighborhoodCursor: null,
      continuations: [],
      neighborhoodTruncated: false,
      totalMemberCount: 0,
      pendingLocateMemberId: null,
      undoStack: [],
      redoStack: [],
    }),

  addMember: async (newMember, links = []) => {
    const workspaceId = activeTreeId();
    if (!workspaceId) return;
    const originArgs = contentOriginArgs(workspaceId);

    const relations = [...ownRelations(newMember), ...links];
    const create = async () => {
      await WorkspaceService.addMember(
        workspaceId,
        newMember,
        ...contentOriginArgs(workspaceId),
      );
      try {
        await createRelations(workspaceId, relations);
      } catch (error) {
        // Without their relations the person would be left loose in the tree,
        // and trying again would add them a second time.
        await WorkspaceService.removeMember(workspaceId, newMember.id).catch(
          () => {},
        );
        throw error;
      }
    };

    await create();
    await get().refreshMembers(workspaceId);
    invalidateDerivedViews();

    if (newMember.date.birth) {
      await syncVitalEventAfterCreate(
        newMember.id,
        "birth",
        newMember.date.birth,
        newMember.birthplace,
        originArgs,
      );
    }
    if (newMember.date.death) {
      await syncVitalEventAfterCreate(
        newMember.id,
        "death",
        newMember.date.death,
        newMember.cemetery,
        originArgs,
      );
    }

    get()._pushHistory({
      undo: async () => {
        await WorkspaceService.removeMember(workspaceId, newMember.id);
        await get().refreshMembers(workspaceId);
      },
      redo: async () => {
        await create();
        await get().refreshMembers(workspaceId);
      },
    });
  },

  removeMember: async (memberId: string) => {
    const workspaceId = activeTreeId();
    if (!workspaceId) return;

    const originalIndex = get().members.findIndex((m) => m.id === memberId);
    const captured = get().members[originalIndex];
    if (!captured) return;

    const key = pendingDeletionKey(workspaceId, memberId);
    if (pendingMemberDeletions.has(key)) return;

    set((state) => ({
      members: state.members.filter((member) => member.id !== memberId),
      redoStack: [],
    }));

    const pending: PendingMemberDeletion = {
      workspaceId,
      member: captured,
      originalIndex,
      timeoutId: setTimeout(() => {
        void commitPendingMemberDeletion(key);
      }, MEMBER_DELETE_GRACE_MS),
      status: "pending",
    };
    pendingMemberDeletions.set(key, pending);

    pending.toastId = toast.info(i18n.t("hooks.member-store.delete-pending"), {
      duration: MEMBER_DELETE_GRACE_MS,
      action: {
        label: i18n.t("hooks.member-store.undo-delete"),
        onClick: () => undoPendingMemberDeletion(key),
      },
    });
  },

  updateMemberPartial: async (
    id: string,
    changes: MemberUpdate,
    requestedTreeId?: string,
  ) => {
    const workspaceId = requestedTreeId ?? activeTreeId();
    if (!workspaceId) return undefined;

    const currentMember = get().members.find((m) => m.id === id);
    const persist = async (update: MemberUpdate) => {
      const finished = trackTraffic();
      let row: MemberDB | undefined;
      let overlapped = true;
      try {
        row = await WorkspaceService.updateMember(
          workspaceId,
          id,
          update,
          ...contentOriginArgs(workspaceId),
        );
      } finally {
        overlapped = finished();
      }
      const writeKey = pendingDeletionKey(workspaceId, id);
      memberWriteCounts.set(
        writeKey,
        (memberWriteCounts.get(writeKey) ?? 0) + 1,
      );
      if (row?.id === id && isActiveTree(workspaceId)) {
        set((state) => ({
          members: state.members.map((m) =>
            m.id === id ? mergeSavedRow(m, row) : m,
          ),
          // Loading more of a large tree rebuilds people from these rows.
          neighborhoodMemberRows: state.neighborhoodMemberRows.map((m) =>
            m.id === id ? row : m,
          ),
        }));
      }
      // The answer holds everything a plain edit changes. A saved view may
      // filter by it, though.
      if (
        overlapped ||
        row?.id !== id ||
        get().activeSavedViewId ||
        REFRESH_KEYS.some((key) => key in update)
      )
        await get().refreshMembers(workspaceId);
      if (isActiveTree(workspaceId)) invalidateDerivedViews();
      return row;
    };

    const row = await persist(changes);
    if ("imageData" in changes && isActiveTree(workspaceId))
      void useStorageStore.getState().refreshStorageUsage();

    if (!currentMember) return row;

    const previous: MemberUpdate = {
      ...memberToEdit(currentMember),
      isCollapsed: currentMember.isCollapsed,
      positionX: currentMember.position.x,
      positionY: currentMember.position.y,
    };
    const reverseChanges: MemberUpdate = {};
    for (const key of Object.keys(changes) as (keyof MemberUpdate)[]) {
      // Never "restore" a value that was not loaded.
      if (DETAIL_ONLY_KEYS.includes(key) && !currentMember.hasDetail) continue;
      reverseChanges[key] = previous[key] as never;
    }
    if (Object.keys(reverseChanges).length === 0) return row;
    // Redo points at the stored portrait instead of uploading it again.
    const redoChanges: MemberUpdate =
      changes.imageData && row?.imageData
        ? { ...changes, imageData: row.imageData }
        : changes;

    get()._pushHistory({
      undo: async () => {
        await persist(reverseChanges);
      },
      redo: async () => {
        await persist(redoChanges);
      },
    });
    return row;
  },

  // Persist collapse/expand state for many members in one request and reflect
  // locally — no full refetch needed since only isCollapsed changed.
  batchSetCollapsed: async (updates) => {
    const workspaceId = activeTreeId();
    if (!workspaceId || updates.length === 0) return;

    const previous = captureCollapsedState(get().members, updates);
    set({ members: applyCollapsedState(get().members, updates) });

    try {
      await WorkspaceService.updateMemberCollapsedBulk(workspaceId, updates);
    } catch (error) {
      if (isActiveTree(workspaceId)) {
        set({ members: applyCollapsedState(get().members, previous) });
        toast.error(i18n.t("tree-view.persistence.collapse-error"));
        await refreshAfterOptimisticFailure(get().refreshMembers, workspaceId);
      }
      throw error;
    }
  },

  // Persist node positions (drag / re-layout) in one request and reflect them
  // locally, instead of re-fetching the whole tree — only coordinates changed.
  persistPositions: async (positions, layout) => {
    const target = layout ?? currentCanvasLayout();
    if (!target || positions.length === 0) return;

    const { workspaceId, savedViewId } = target;
    const isCurrentView = () =>
      isActiveTree(workspaceId) && get().activeSavedViewId === savedViewId;
    const persist = async (updates: { id: string; x: number; y: number }[]) => {
      const finished = trackTraffic();
      let overlapped = true;
      try {
        await save(updates);
      } finally {
        overlapped = finished();
      }
      // A refresh that ran meanwhile may have brought the old positions back.
      if (overlapped) await get().refreshMembers(workspaceId);
    };
    const save = async (updates: { id: string; x: number; y: number }[]) => {
      if (savedViewId) {
        await WorkspaceService.updateSavedViewPositions(
          workspaceId,
          savedViewId,
          updates.map((p) => ({
            node_id: p.id,
            position_x: p.x,
            position_y: p.y,
          })),
        );
        if (
          isActiveTree(workspaceId) &&
          get().activeSavedViewId === savedViewId
        ) {
          const byId = new Map(
            get().savedViewPositions.map((p) => [p.node_id, p]),
          );
          for (const p of updates)
            byId.set(p.id, { node_id: p.id, position_x: p.x, position_y: p.y });
          set({ savedViewPositions: [...byId.values()] });
        }
      } else {
        await WorkspaceService.updateMemberPositions(
          workspaceId,
          updates.map((p) => ({ id: p.id, positionX: p.x, positionY: p.y })),
        );
      }
    };

    // The canvas was left before the save started: there is nothing to show
    // or undo on the one that is open now.
    if (!isCurrentView()) {
      try {
        await persist(positions);
      } catch (error) {
        toast.error(i18n.t("tree-view.persistence.positions-error"));
        throw error;
      }
      return;
    }

    const oldPositions = capturePositions(get().members, positions);
    set({ members: applyPositionState(get().members, positions) });

    try {
      await persist(positions);
    } catch (error) {
      toast.error(i18n.t("tree-view.persistence.positions-error"));
      if (isCurrentView()) {
        set({ members: applyPositionState(get().members, oldPositions) });
        await refreshAfterOptimisticFailure(get().refreshMembers, workspaceId);
      }
      throw error;
    }
    if (!isActiveTree(workspaceId)) return;

    get()._pushHistory({
      undo: async () => {
        if (isCurrentView())
          set({ members: applyPositionState(get().members, oldPositions) });
        try {
          await persist(oldPositions);
        } catch (error) {
          if (isCurrentView()) {
            set({ members: applyPositionState(get().members, positions) });
            await refreshAfterOptimisticFailure(
              get().refreshMembers,
              workspaceId,
            );
          }
          throw error;
        }
      },
      redo: async () => {
        if (isCurrentView())
          set({ members: applyPositionState(get().members, positions) });
        try {
          await persist(positions);
        } catch (error) {
          if (isCurrentView()) {
            set({ members: applyPositionState(get().members, oldPositions) });
            await refreshAfterOptimisticFailure(
              get().refreshMembers,
              workspaceId,
            );
          }
          throw error;
        }
      },
    });
  },

  updateLayout: async () => {
    const workspaceId = activeTreeId();
    const { members, refreshMembers, persistPositions } = get();
    if (!workspaceId) return;

    set({ isLayouting: true });
    try {
      const newPositions = await treeProcessorClient.computeLayout(
        workspaceId,
        members,
        generationRowGap(workspaceId),
      );
      await persistPositions(
        Object.entries(newPositions).map(([id, pos]) => ({
          id,
          x: pos.x,
          y: pos.y,
        })),
      );
    } catch (error) {
      console.error("Failed to update layout:", error);
      toast.error(i18n.t("hooks.member-store.layout-error"));
      await refreshMembers(workspaceId);
    } finally {
      set({ isLayouting: false });
    }
  },

  addRelation: (fromMemberId, toMemberId, relationType) =>
    get().addRelations([{ fromMemberId, toMemberId, relationType }]),

  addRelations: async (relations) => {
    const workspaceId = activeTreeId();
    if (!workspaceId) return;
    await createRelations(workspaceId, relations);
    await get().refreshMembers(workspaceId);
    invalidateDerivedViews();

    get()._pushHistory({
      undo: async () => {
        await deleteRelations(workspaceId, relations);
        await get().refreshMembers(workspaceId);
      },
      redo: async () => {
        await createRelations(workspaceId, relations);
        await get().refreshMembers(workspaceId);
      },
    });
  },

  removeRelation: async (fromId: string, toId: string, type: RelationType) => {
    const workspaceId = activeTreeId();
    if (!workspaceId) return;
    await WorkspaceService.removeRelation(workspaceId, fromId, toId, type);
    await get().refreshMembers(workspaceId);
    invalidateDerivedViews();

    get()._pushHistory({
      undo: async () => {
        await WorkspaceService.addRelation(workspaceId, fromId, toId, type);
        await get().refreshMembers(workspaceId);
      },
      redo: async () => {
        await WorkspaceService.removeRelation(workspaceId, fromId, toId, type);
        await get().refreshMembers(workspaceId);
      },
    });
  },

  // Remove a couple/sibling link, which is stored as up to two directional
  // rows. Deleting them as two separate removeRelation calls would each run a
  // full refresh, and the worker re-derives the edge from the surviving row
  // between them — so the edge flashes back for one frame before vanishing.
  // Delete both directions together, then refresh exactly once.
  removeRelationBidirectional: async (
    idA: string,
    idB: string,
    type: RelationType,
  ) => {
    const workspaceId = activeTreeId();
    if (!workspaceId) return;

    // Capture which directions actually exist so we delete (and undo) exactly
    // those — a link may be stored in one or both directions.
    const members = get().members;
    const hasForward = !!members
      .find((m) => m.id === idA)
      ?.relations?.some((r) => r.toMemberId === idB && r.relationType === type);
    const hasBackward = !!members
      .find((m) => m.id === idB)
      ?.relations?.some((r) => r.toMemberId === idA && r.relationType === type);

    if (!hasForward && !hasBackward) return;

    const removeBoth = () =>
      Promise.all([
        hasForward
          ? WorkspaceService.removeRelation(workspaceId, idA, idB, type)
          : Promise.resolve(),
        hasBackward
          ? WorkspaceService.removeRelation(workspaceId, idB, idA, type)
          : Promise.resolve(),
      ]);
    const addBoth = () =>
      Promise.all([
        hasForward
          ? WorkspaceService.addRelation(workspaceId, idA, idB, type)
          : Promise.resolve(),
        hasBackward
          ? WorkspaceService.addRelation(workspaceId, idB, idA, type)
          : Promise.resolve(),
      ]);

    await removeBoth();
    await get().refreshMembers(workspaceId);
    invalidateDerivedViews();

    get()._pushHistory({
      undo: async () => {
        await addBoth();
        await get().refreshMembers(workspaceId);
      },
      redo: async () => {
        await removeBoth();
        await get().refreshMembers(workspaceId);
      },
    });
  },

  addDisease: async (memberId: string, disease: DiseaseInput) => {
    const workspaceId = activeTreeId();
    if (!workspaceId) return;
    const id = crypto.randomUUID();
    await WorkspaceService.addDisease(
      workspaceId,
      id,
      memberId,
      disease,
      ...contentOriginArgs(workspaceId),
    );
    await get().fetchMemberDetail(memberId, true);
    invalidateDerivedViews();
  },

  updateDisease: async (
    memberId: string,
    diseaseId: string,
    disease: DiseaseInput,
  ) => {
    const workspaceId = activeTreeId();
    if (!workspaceId) return;
    await WorkspaceService.updateDisease(workspaceId, diseaseId, disease);
    await get().fetchMemberDetail(memberId, true);
    invalidateDerivedViews();
  },

  removeDisease: async (memberId: string, diseaseId: string) => {
    const workspaceId = activeTreeId();
    if (!workspaceId) return;
    await WorkspaceService.removeDisease(workspaceId, diseaseId);
    await get().fetchMemberDetail(memberId, true);
    invalidateDerivedViews();
  },
}));
