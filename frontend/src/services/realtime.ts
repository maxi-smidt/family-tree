/**
 * Real-time tree-change notifications via Server-Sent Events.
 *
 * EventSource cannot include an Authorization header, so the access JWT is
 * exchanged for a one-purpose, short-lived SSE ticket. Reconnection uses
 * exponential backoff capped at 30 s.
 */

import { toast } from "sonner";
import i18n from "@/i18n/i18n";
import { api, CLIENT_ID } from "@/services/api";
import { useActivityStore } from "@/hooks/useActivityStore";
import { useAdminViewStore } from "@/hooks/useAdminViewStore";
import { useAuthStore } from "@/hooks/useAuthStore";
import { invalidateDerivedViews } from "@/hooks/invalidateDerivedViews";
import { useJobStore } from "@/hooks/useJobStore";
import { useEventStore } from "@/hooks/useEventStore";
import { useFriendStore } from "@/hooks/useFriendStore";
import { useIdentityLinkStore } from "@/hooks/useIdentityLinkStore";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { useCitationStore } from "@/hooks/useCitationStore";
import { useNotificationStore } from "@/hooks/useNotificationStore";
import { useStorageStore } from "@/hooks/useStorageStore";
import { useStoryStore } from "@/hooks/useStoryStore";
import { useSectionStore } from "@/hooks/useSectionStore";
import { refreshTaskStore } from "@/hooks/taskStoreRegistry";
import { usePresenceStore } from "@/hooks/usePresenceStore";
import { isActiveTree, useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { PresenceUserDB } from "@/types/presence";
import { NotificationDB } from "@/types/notification";
import { transcriptionErrorMessage } from "@/utils/transcriptionErrors";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api";

let source: EventSource | null = null;
let reconnectAttempts = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let stopped = false;
let connecting = false;
let generation = 0;

// The server sends a "ping" every 25 s. A connection that stays silent for
// longer died without the browser noticing, typically while asleep.
const SILENCE_LIMIT_MS = 70_000;
const WATCHDOG_INTERVAL_MS = 15_000;
let watchdogTimer: ReturnType<typeof setInterval> | undefined;
let lastHeardAt = 0;
// Whether events may have been missed before the connection opens.
let missedEvents = false;

/** Citations load only where they are shown (and only when Documents is
 *  visible), so a change refreshes them only once something has loaded them. */
function refreshLoadedCitations(workspaceId: string): void {
  const store = useCitationStore.getState();
  if (store.initialized)
    void store.refreshCitations(workspaceId).catch(() => {});
}

// The active tree can vanish from the user's list (access revoked, tree
// deleted, ownership transferred). loadTrees() drops the stale selection —
// detect that here and say why the canvas just switched/emptied, instead
// of failing silently (#813/#814).
async function reloadWorkspaces(): Promise<void> {
  const before = useWorkspaceStore.getState().selectedTree;
  try {
    await useWorkspaceStore.getState().loadTrees();
  } catch {
    // A replacement selection may fail to open; the next event retries.
  }
  const after = useWorkspaceStore.getState().selectedTree;
  if (before && after?.id !== before.id) {
    toast.error(i18n.t("tree-view.access-revoked", { name: before.name }));
  }
}

const domainRefreshers: Record<string, (workspaceId: string) => void> = {
  member: (id) => void useMemberStore.getState().refreshMembers(id),
  event: (id) => void useEventStore.getState().refreshEvents(id),
  story: (id) => void useStoryStore.getState().refreshStories(id),
  task: refreshTaskStore,
  document: (id) => {
    void useDocumentStore.getState().refreshDocuments(id);
    // A deleted or edited document changes its citations and their quotes.
    refreshLoadedCitations(id);
  },
  citation: refreshLoadedCitations,
  gallery: (id) => void useGalleryStore.getState().refreshGalleryImages(id),
  section: (id) => void useSectionStore.getState().refreshSections(id),
};

/** Events sent while the connection was down are gone, so load again whatever
 *  is already on screen or cached. */
async function resync(): Promise<void> {
  await reloadWorkspaces();
  void useNotificationStore
    .getState()
    .load()
    .catch(() => {});
  void useFriendStore
    .getState()
    .loadIncoming()
    .catch(() => {});

  const workspaceId = useWorkspaceStore.getState().selectedTree?.id;
  if (!workspaceId) return;
  invalidateDerivedViews();
  const loaded: Record<string, boolean> = {
    member: true,
    citation: true, // Skipped until something has loaded them.
    task: true, // The registry skips it until the feature is loaded.
    event: useEventStore.getState().initialized,
    story: useStoryStore.getState().initialized,
    document: useDocumentStore.getState().initialized,
    gallery: useGalleryStore.getState().initialized,
    section: useSectionStore.getState().initialized,
  };
  for (const [domain, refresh] of Object.entries(domainRefreshers))
    if (loaded[domain]) refresh(workspaceId);
}

/** Open the SSE connection (idempotent if already open). */
export function startRealtime(): void {
  stopped = false;
  watchdogTimer ??= setInterval(reconnectIfSilent, WATCHDOG_INTERVAL_MS);
  if (source !== null || connecting) return;
  void connect();
}

async function connect(): Promise<void> {
  if (stopped || source !== null || connecting) return;
  const attempt = generation;
  connecting = true;
  let ticket: string;
  try {
    ({ ticket } = await api.post<{ ticket: string }>("/sse/ticket"));
  } catch {
    if (!stopped && attempt === generation) scheduleReconnect();
    return;
  } finally {
    if (attempt === generation) connecting = false;
  }
  if (stopped || attempt !== generation) return;

  const url = `${API_BASE}/sse/events?ticket=${encodeURIComponent(ticket)}`;
  const eventSource = new EventSource(url);
  source = eventSource;

  lastHeardAt = Date.now();

  eventSource.onopen = () => {
    reconnectAttempts = 0;
    lastHeardAt = Date.now();
    if (missedEvents) void resync();
    missedEvents = false;
  };
  eventSource.addEventListener("ping", () => {
    lastHeardAt = Date.now();
  });

  const onTreeListChanged = () => void reloadWorkspaces();

  eventSource.addEventListener(
    "workspace.ownership_changed",
    onTreeListChanged,
  );
  eventSource.addEventListener("workspace.access_changed", onTreeListChanged);
  eventSource.addEventListener("workspace.deleted", onTreeListChanged);

  eventSource.addEventListener("backup.completed", () => {
    useAdminViewStore.getState().bumpBackupTick();
  });

  eventSource.addEventListener("purge.ran", () => {
    useAdminViewStore.getState().bumpPurgeTick();
  });

  eventSource.addEventListener("session.invalidate", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as { reason: string };
    const key =
      data.reason === "pending_deletion"
        ? "auth.session.invalidated-pending-deletion"
        : "auth.session.invalidated-deactivated";
    stopRealtime();
    useAuthStore.getState().logout();
    toast.error(i18n.t(key));
  });

  eventSource.addEventListener("activity.entry_added", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      workspace_id: string;
    };
    if (!isActiveTree(data.workspace_id)) return;
    void useActivityStore.getState().refreshActivity(data.workspace_id);
  });

  eventSource.addEventListener("activity.cleared", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      workspace_id: string;
    };
    if (!isActiveTree(data.workspace_id)) return;
    void useActivityStore.getState().setPage(0, data.workspace_id);
  });

  eventSource.addEventListener("workspace.content_changed", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      workspace_id: string;
      domain: string;
      actor_user_id?: string;
      client_id?: string;
    };
    if (!isActiveTree(data.workspace_id)) return;
    if (data.actor_user_id) {
      usePresenceStore.getState().markActivity(data.actor_user_id);
    }
    // Only this tab's saves in the member store carry its id, and that store
    // has applied them already. Reloading here would fetch the whole tree
    // again after every edit. Other domains (a birth event that follows the
    // birth date) still reload.
    if (data.domain !== "member" || data.client_id !== CLIENT_ID)
      domainRefreshers[data.domain]?.(data.workspace_id);
    if (data.domain === "member") refreshLoadedCitations(data.workspace_id);
  });

  // An AI transcription this person started finished (#1123). Everyone
  // else's list refreshes through workspace.content_changed.
  eventSource.addEventListener("document.transcription_finished", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      workspace_id: string;
      document_id: string;
      file_id: string;
      filename: string | null;
      status: "done" | "failed";
      error: string | null;
    };
    if (isActiveTree(data.workspace_id)) {
      const store = useDocumentStore.getState();
      store.onTranscriptionFinished(
        data.workspace_id,
        data.document_id,
        data.file_id,
        data.status,
        data.error,
      );
      void store.refreshDocuments(data.workspace_id).catch(() => {});
    }
    const name =
      data.filename || i18n.t("sheet.member-sheet.documents.ai.untitled");
    if (data.status === "done") {
      toast.success(i18n.t("sheet.member-sheet.documents.ai.done", { name }));
    } else {
      const t = (key: string) =>
        i18n.t(`sheet.member-sheet.documents.ai.${key}`);
      toast.error(
        i18n.t("sheet.member-sheet.documents.ai.failed-toast", {
          name,
          error: transcriptionErrorMessage(t, data.error),
        }),
      );
    }
  });

  eventSource.addEventListener("friend.request_received", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      requester_id: string;
      requester_username: string;
    };
    void useFriendStore.getState().loadIncoming();
    toast.info(
      i18n.t("auth.friends.new-request", { name: data.requester_username }),
    );
  });

  eventSource.addEventListener("invitation.received", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      workspace_id: string;
      workspace_name: string;
    };
    void useWorkspaceStore.getState().loadTrees();
    toast.info(
      i18n.t("dialog.share-tree.invitation-received", {
        name: data.workspace_name,
      }),
    );
  });

  // Persistent notification inbox (#726). Toasts above stay as the immediate
  // nudge; this just keeps the bell's list/badge live. No toast here — it
  // would double up with the ones already fired above for the same events.
  eventSource.addEventListener("notification.created", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as NotificationDB;
    useNotificationStore.getState().addFromEvent(data);
    // A first request or link makes "Identity links" show up in the menu.
    if (data.type.startsWith("identity_link_")) {
      const identityLinks = useIdentityLinkStore.getState();
      void identityLinks.loadClaimInbox();
      const workspace = useWorkspaceStore.getState().selectedTree;
      if (workspace?.role === "owner") {
        void identityLinks.loadWorkspaceLinks(workspace.id);
      }
    }
  });

  eventSource.addEventListener("presence.updated", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      workspace_id: string;
      users: PresenceUserDB[];
    };
    if (!isActiveTree(data.workspace_id)) return;
    usePresenceStore.getState().setRoster(data.workspace_id, data.users);
  });

  eventSource.addEventListener("workspace.layout_changed", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      workspace_id: string;
      actor_user_id?: string;
      client_id?: string;
    };
    if (!isActiveTree(data.workspace_id)) return;
    if (data.actor_user_id) {
      usePresenceStore.getState().markActivity(data.actor_user_id);
    }
    if (data.client_id === CLIENT_ID) return;
    void useMemberStore.getState().refreshMembers(data.workspace_id);
  });

  eventSource.addEventListener("job.progress", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      job_id: string;
      pct: number;
    };
    useJobStore.getState().onProgress(data.job_id, data.pct);
  });

  eventSource.addEventListener("job.done", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      job_id: string;
      workspace_id: string;
    };
    useJobStore.getState().onDone(data.job_id, data.workspace_id);
  });

  eventSource.addEventListener("job.failed", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      job_id: string;
      error: string;
    };
    useJobStore.getState().onFailed(data.job_id, data.error);
  });

  eventSource.addEventListener("storage.warning", (e) => {
    const data = JSON.parse((e as MessageEvent).data) as {
      workspace_id: string;
      used_bytes: number;
      quota_bytes: number;
    };
    if (!isActiveTree(data.workspace_id)) return;
    void useStorageStore.getState().refreshStorageUsage(data.workspace_id);
    toast.warning(i18n.t("storage-usage.quota-warning"));
  });

  eventSource.onerror = () => {
    eventSource.close();
    if (source !== eventSource) return;
    source = null;
    if (stopped) return;
    scheduleReconnect();
  };
}

function reconnectIfSilent(): void {
  if (source === null || Date.now() - lastHeardAt <= SILENCE_LIMIT_MS) return;
  source.close();
  source = null;
  missedEvents = true;
  void connect();
}

function scheduleReconnect(): void {
  missedEvents = true;
  const delay = Math.min(1000 * 2 ** reconnectAttempts, 30_000);
  reconnectAttempts++;
  reconnectTimer = setTimeout(() => void connect(), delay);
}

/** Close the SSE connection and cancel any pending reconnect. */
export function stopRealtime(): void {
  stopped = true;
  generation++;
  connecting = false;
  missedEvents = false;
  clearTimeout(reconnectTimer);
  clearInterval(watchdogTimer);
  watchdogTimer = undefined;
  source?.close();
  source = null;
  reconnectAttempts = 0;
}
