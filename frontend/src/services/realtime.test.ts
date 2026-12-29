/**
 * Unit tests for the realtime SSE client.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mapDocumentFromDB } from "@/types/document";

// ---------------------------------------------------------------------------
// Fake EventSource
// ---------------------------------------------------------------------------

type Listener = (event: MessageEvent) => void;

class FakeEventSource {
  static instance: FakeEventSource | null = null;

  url: string;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;

  private listeners: Map<string, Listener[]> = new Map();
  closed = false;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instance = this;
  }

  addEventListener(type: string, fn: Listener): void {
    const existing = this.listeners.get(type) ?? [];
    this.listeners.set(type, [...existing, fn]);
  }

  /** Dispatch a named event to all registered listeners. */
  dispatch(type: string, data: unknown): void {
    const fns = this.listeners.get(type) ?? [];
    const ev = { data: JSON.stringify(data) } as MessageEvent;
    for (const fn of fns) fn(ev);
  }

  close(): void {
    this.closed = true;
  }
}

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock("@/services/api", () => ({
  CLIENT_ID: "this-tab",
  api: {
    post: vi.fn().mockResolvedValue({ ticket: "test-sse-ticket" }),
  },
}));

vi.mock("@/hooks/useWorkspaceStore", () => {
  const loadTrees = vi.fn().mockResolvedValue(undefined);
  const state: { selectedTree?: { id: string; name: string } } = {};
  return {
    useWorkspaceStore: {
      getState: () => ({
        loadTrees,
        selectedTree: state.selectedTree,
      }),
      // Test-only handle to mutate the fake selection between events.
      __state: state,
    },
    activeTreeId: () => state.selectedTree?.id,
    isActiveTree: vi.fn(() => true),
  };
});

vi.mock("@/hooks/useJobStore", () => {
  const onProgress = vi.fn();
  const onDone = vi.fn();
  const onFailed = vi.fn();
  return {
    useJobStore: {
      getState: () => ({ onProgress, onDone, onFailed }),
    },
  };
});

vi.mock("@/hooks/useAuthStore", () => {
  const logout = vi.fn();
  return {
    useAuthStore: {
      getState: () => ({ logout }),
    },
  };
});

vi.mock("@/hooks/usePresenceStore", () => {
  const setRoster = vi.fn();
  const markActivity = vi.fn();
  return {
    usePresenceStore: { getState: () => ({ setRoster, markActivity }) },
  };
});

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), info: vi.fn(), warning: vi.fn(), success: vi.fn() },
}));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

async function waitForEventSource(): Promise<FakeEventSource> {
  await vi.waitFor(() => expect(FakeEventSource.instance).not.toBeNull());
  return FakeEventSource.instance!;
}

describe("realtime", () => {
  beforeEach(async () => {
    // Install the fake EventSource globally before each test.
    vi.stubGlobal("EventSource", FakeEventSource);
    FakeEventSource.instance = null;

    // Reset module state between tests by re-importing.
    vi.resetModules();
    // The re-imported i18n has no texts yet.
    const { switchLanguage } = await import("@/i18n/i18n");
    await switchLanguage("en");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("startRealtime opens an EventSource with an SSE ticket in the URL", async () => {
    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();

    const eventSource = await waitForEventSource();
    expect(eventSource.url).toContain("/sse/events?ticket=");
    expect(eventSource.url).toContain("test-sse-ticket");

    stopRealtime();
  });

  it("loads again what may have changed while the connection was down", async () => {
    const { useWorkspaceStore } = await import("@/hooks/useWorkspaceStore");
    const loadTrees = useWorkspaceStore.getState().loadTrees;
    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    const first = await waitForEventSource();
    first.onopen?.();
    expect(loadTrees).not.toHaveBeenCalled();

    vi.useFakeTimers();
    try {
      first.onerror?.();
      await vi.advanceTimersByTimeAsync(1000);
    } finally {
      vi.useRealTimers();
    }
    const second = FakeEventSource.instance!;
    expect(second).not.toBe(first);
    second.onopen?.();

    expect(loadTrees).toHaveBeenCalledOnce();
    stopRealtime();
  });

  it("replaces a connection that went silent, but not one that is only quiet", async () => {
    vi.useFakeTimers();
    try {
      const { startRealtime, stopRealtime } = await import("./realtime");
      startRealtime();
      await vi.advanceTimersByTimeAsync(0);
      const first = FakeEventSource.instance!;
      first.onopen?.();

      for (let i = 0; i < 5; i++) {
        await vi.advanceTimersByTimeAsync(25_000);
        first.dispatch("ping", {});
      }
      expect(first.closed).toBe(false);

      await vi.advanceTimersByTimeAsync(90_000);
      expect(first.closed).toBe(true);
      expect(FakeEventSource.instance).not.toBe(first);
      stopRealtime();
    } finally {
      vi.useRealTimers();
    }
  });

  it("dispatching workspace.ownership_changed triggers loadTrees", async () => {
    const { useWorkspaceStore } = await import("@/hooks/useWorkspaceStore");
    const loadTrees = useWorkspaceStore.getState().loadTrees;

    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    await waitForEventSource();

    FakeEventSource.instance!.dispatch("workspace.ownership_changed", {
      workspace_id: "t1",
    });

    expect(loadTrees).toHaveBeenCalled();
    stopRealtime();
  });

  it("dispatching workspace.access_changed triggers loadTrees", async () => {
    const { useWorkspaceStore } = await import("@/hooks/useWorkspaceStore");
    const loadTrees = useWorkspaceStore.getState().loadTrees;

    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    await waitForEventSource();

    FakeEventSource.instance!.dispatch("workspace.access_changed", {
      workspace_id: "t1",
    });

    expect(loadTrees).toHaveBeenCalled();
    stopRealtime();
  });

  it("dispatching workspace.deleted triggers loadTrees", async () => {
    const { useWorkspaceStore } = await import("@/hooks/useWorkspaceStore");
    const loadTrees = useWorkspaceStore.getState().loadTrees;

    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    await waitForEventSource();

    FakeEventSource.instance!.dispatch("workspace.deleted", {
      workspace_id: "t1",
    });

    expect(loadTrees).toHaveBeenCalled();
    stopRealtime();
  });

  it("toasts when the active tree disappears after workspace.access_changed (#814)", async () => {
    const { useWorkspaceStore } = await import("@/hooks/useWorkspaceStore");
    const { toast } = await import("sonner");
    const state = (
      useWorkspaceStore as unknown as {
        __state: { selectedTree?: { id: string; name: string } };
      }
    ).__state;
    state.selectedTree = { id: "t1", name: "Family" };
    // loadTrees drops the stale selection (access revoked server-side).
    vi.mocked(useWorkspaceStore.getState().loadTrees).mockImplementationOnce(
      async () => {
        state.selectedTree = undefined;
      },
    );

    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    await waitForEventSource();

    FakeEventSource.instance!.dispatch("workspace.access_changed", {
      workspace_id: "t1",
    });

    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
    stopRealtime();
  });

  it("does not toast when the active tree survives workspace.access_changed", async () => {
    const { useWorkspaceStore } = await import("@/hooks/useWorkspaceStore");
    const { toast } = await import("sonner");
    const state = (
      useWorkspaceStore as unknown as {
        __state: { selectedTree?: { id: string; name: string } };
      }
    ).__state;
    state.selectedTree = { id: "t1", name: "Family" };

    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    await waitForEventSource();

    // Someone else's membership changed — our tree is unaffected.
    FakeEventSource.instance!.dispatch("workspace.access_changed", {
      workspace_id: "t1",
    });

    await vi.waitFor(() =>
      expect(useWorkspaceStore.getState().loadTrees).toHaveBeenCalled(),
    );
    // Give the async reload a chance to (not) toast.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(toast.error).not.toHaveBeenCalled();
    stopRealtime();
  });

  it("highlights the actor when a tree mutation arrives", async () => {
    const { usePresenceStore } = await import("@/hooks/usePresenceStore");
    const markActivity = usePresenceStore.getState().markActivity;
    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    await waitForEventSource();

    FakeEventSource.instance!.dispatch("workspace.content_changed", {
      workspace_id: "t1",
      domain: "unknown",
      actor_user_id: "editor-1",
    });

    expect(markActivity).toHaveBeenCalledWith("editor-1");
    stopRealtime();
  });

  it("reloads people for others' changes but not for this tab's own", async () => {
    const { useMemberStore } = await import("@/hooks/useMemberStore");
    const { useEventStore } = await import("@/hooks/useEventStore");
    const { startRealtime, stopRealtime } = await import("./realtime");
    const refreshMembers = vi
      .spyOn(useMemberStore.getState(), "refreshMembers")
      .mockResolvedValue(undefined);
    const refreshEvents = vi
      .spyOn(useEventStore.getState(), "refreshEvents")
      .mockResolvedValue(undefined);
    startRealtime();
    await waitForEventSource();
    const change = (type: string, domain: string, clientId?: string) =>
      FakeEventSource.instance!.dispatch(type, {
        workspace_id: "t1",
        domain,
        client_id: clientId,
      });

    change("workspace.content_changed", "member", "this-tab");
    change("workspace.layout_changed", "member", "this-tab");
    expect(refreshMembers).not.toHaveBeenCalled();
    // A birth date edit also changes the birth event, which has its own store.
    change("workspace.content_changed", "event", "this-tab");
    expect(refreshEvents).toHaveBeenCalledTimes(1);

    change("workspace.content_changed", "member", "other-tab");
    change("workspace.content_changed", "member");
    change("workspace.layout_changed", "member", "other-tab");
    expect(refreshMembers).toHaveBeenCalledTimes(3);

    stopRealtime();
    refreshMembers.mockRestore();
    refreshEvents.mockRestore();
  });

  it.each(["done", "failed"])(
    "refreshes document state and notifies when a transcription is %s",
    async (status) => {
      const { useDocumentStore } = await import("@/hooks/useDocumentStore");
      const refresh = vi
        .spyOn(useDocumentStore.getState(), "refreshDocuments")
        .mockReturnValue(new Promise(() => {}));
      useDocumentStore.setState({
        documents: [
          mapDocumentFromDB({
            id: "d1",
            title: "Letter",
            description: null,
            document_date: null,
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-01T00:00:00Z",
            files: [
              {
                id: "f1",
                kind: "file",
                filename: "letter.png",
                url: "/letter.png",
                mime_type: "image/png",
                size: 10,
                created_at: "2026-01-01T00:00:00Z",
                has_text: false,
                transcription_status: "pending",
              },
            ],
          }),
        ],
      });
      const { toast } = await import("sonner");
      const { startRealtime, stopRealtime } = await import("./realtime");
      startRealtime();
      const eventSource = await waitForEventSource();

      eventSource.dispatch("document.transcription_finished", {
        workspace_id: "t1",
        document_id: "d1",
        file_id: "f1",
        filename: "letter.png",
        status,
        error: status === "failed" ? "empty_result" : null,
      });

      expect(refresh).toHaveBeenCalledWith("t1");
      // Completion must reach the UI even while the list request is stalled.
      expect(useDocumentStore.getState().documents[0].files[0]).toMatchObject({
        transcriptionStatus: status,
        hasText: status === "done",
        transcriptionError: status === "failed" ? "empty_result" : null,
      });
      const notification = status === "done" ? toast.success : toast.error;
      expect(notification).toHaveBeenCalledWith(
        expect.stringContaining("letter.png"),
      );
      stopRealtime();
      refresh.mockRestore();
    },
  );

  it("stopRealtime closes the EventSource", async () => {
    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();

    const es = await waitForEventSource();
    stopRealtime();

    expect(es.closed).toBe(true);
  });

  it("dispatching session.invalidate logs out and closes the connection", async () => {
    const { useAuthStore } = await import("@/hooks/useAuthStore");
    const logout = useAuthStore.getState().logout;

    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    const es = await waitForEventSource();

    es.dispatch("session.invalidate", { reason: "deactivated" });

    expect(logout).toHaveBeenCalled();
    expect(es.closed).toBe(true);
    stopRealtime();
  });

  it("startRealtime is idempotent (does not open a second connection)", async () => {
    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    const first = await waitForEventSource();

    // Replace instance so we can detect if a new one is created.
    FakeEventSource.instance = null;
    startRealtime();

    expect(FakeEventSource.instance).toBeNull(); // no new connection
    stopRealtime();
    // Clean up first instance.
    first?.close();
  });

  it("dispatching job.progress calls onProgress with job_id and pct", async () => {
    const { useJobStore } = await import("@/hooks/useJobStore");
    const { onProgress } = useJobStore.getState();

    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    await waitForEventSource();

    FakeEventSource.instance!.dispatch("job.progress", {
      job_id: "job-1",
      pct: 42,
    });

    expect(onProgress).toHaveBeenCalledWith("job-1", 42);
    stopRealtime();
  });

  it("dispatching job.done calls onDone with job_id and workspace_id", async () => {
    const { useJobStore } = await import("@/hooks/useJobStore");
    const { onDone } = useJobStore.getState();

    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    await waitForEventSource();

    FakeEventSource.instance!.dispatch("job.done", {
      job_id: "job-1",
      workspace_id: "tree-42",
    });

    expect(onDone).toHaveBeenCalledWith("job-1", "tree-42");
    stopRealtime();
  });

  it("dispatching job.failed calls onFailed with job_id and error", async () => {
    const { useJobStore } = await import("@/hooks/useJobStore");
    const { onFailed } = useJobStore.getState();

    const { startRealtime, stopRealtime } = await import("./realtime");
    startRealtime();
    await waitForEventSource();

    FakeEventSource.instance!.dispatch("job.failed", {
      job_id: "job-1",
      error: "quota exceeded",
    });

    expect(onFailed).toHaveBeenCalledWith("job-1", "quota exceeded");
    stopRealtime();
  });
});

describe("activity history events", () => {
  it("returns other sessions to the first page after a clear, ignoring other workspaces", async () => {
    const { useActivityStore } = await import("@/hooks/useActivityStore");
    const { isActiveTree } = await import("@/hooks/useWorkspaceStore");
    const setPage = vi
      .spyOn(useActivityStore.getState(), "setPage")
      .mockResolvedValue(undefined);
    vi.stubGlobal("EventSource", FakeEventSource);
    FakeEventSource.instance = null;
    const { startRealtime, stopRealtime } = await import("./realtime");
    try {
      startRealtime();
      const source = await waitForEventSource();
      vi.mocked(isActiveTree)
        .mockReturnValueOnce(false)
        .mockReturnValueOnce(true);
      source.dispatch("activity.cleared", { workspace_id: "other" });
      expect(setPage).not.toHaveBeenCalled();
      source.dispatch("activity.cleared", { workspace_id: "active" });
      expect(setPage).toHaveBeenCalledExactlyOnceWith(0, "active");
    } finally {
      stopRealtime();
      setPage.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
