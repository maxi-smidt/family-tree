import { useCallback, useEffect, useState } from "react";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { ShareArea } from "@/types/workspace";

export interface DeferredLoad {
  /** The load failed, so an empty store does not mean there is nothing. */
  failed: boolean;
  retry: () => void;
}

/** Load a store the first time a view needs it. `area` is the sharing area it
 *  belongs to: one that is hidden from this user is never asked for. */
export function useDeferredStoreLoad(
  initialized: boolean,
  refresh: (workspaceId: string) => void | Promise<void>,
  area?: ShareArea,
): DeferredLoad {
  const selectedTree = useWorkspaceStore((s) => s.selectedTree);
  const workspaceId = selectedTree?.id;
  const hidden = !!area && !!selectedTree?.restrictions?.includes(area);
  const needed = !initialized && !hidden;
  const [failedFor, setFailedFor] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setFailedFor(null);
    try {
      await refresh(workspaceId);
    } catch (error) {
      console.error(error);
      setFailedFor(workspaceId);
    }
  }, [workspaceId, refresh]);

  useEffect(() => {
    if (needed && selectedTree) void load();
  }, [needed, selectedTree, load]);

  return {
    failed: needed && !!workspaceId && failedFor === workspaceId,
    retry: () => void load(),
  };
}

/** Several loads that are shown together. */
export function combineLoads(...loads: DeferredLoad[]): DeferredLoad {
  const failed = loads.filter((load) => load.failed);
  return {
    failed: failed.length > 0,
    retry: () => failed.forEach((load) => load.retry()),
  };
}
