import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useDeferredStoreLoad } from "./useDeferredStoreLoad";
import { useWorkspaceStore } from "./useWorkspaceStore";
import { Workspace } from "@/types/workspace";

const TREE: Workspace = {
  id: "tree-123",
  name: "Test Workspace",
  role: "owner",
};

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState({ selectedTree: undefined });
});

describe("useDeferredStoreLoad", () => {
  it("calls refresh with selectedTree.id when not initialized and tree is selected", () => {
    useWorkspaceStore.setState({ selectedTree: TREE });
    const refresh = vi.fn();

    renderHook(() => useDeferredStoreLoad(false, refresh));

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith(TREE.id);
  });

  it("does NOT call refresh when already initialized", () => {
    useWorkspaceStore.setState({ selectedTree: TREE });
    const refresh = vi.fn();

    renderHook(() => useDeferredStoreLoad(true, refresh));

    expect(refresh).not.toHaveBeenCalled();
  });

  it("does NOT call refresh when no selectedTree", () => {
    useWorkspaceStore.setState({ selectedTree: undefined });
    const refresh = vi.fn();

    renderHook(() => useDeferredStoreLoad(false, refresh));

    expect(refresh).not.toHaveBeenCalled();
  });

  it("reports a failed load and loads again on retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    useWorkspaceStore.setState({ selectedTree: TREE });
    const refresh = vi.fn().mockRejectedValueOnce(new Error("offline"));

    const { result } = renderHook(() => useDeferredStoreLoad(false, refresh));
    await waitFor(() => expect(result.current.failed).toBe(true));

    await act(async () => result.current.retry());

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(result.current.failed).toBe(false);
  });

  it("does not ask for an area that is hidden from this user", () => {
    useWorkspaceStore.setState({
      selectedTree: { ...TREE, role: "viewer", restrictions: ["events"] },
    });
    const refresh = vi.fn();

    renderHook(() => useDeferredStoreLoad(false, refresh, "events"));

    expect(refresh).not.toHaveBeenCalled();
  });
});
