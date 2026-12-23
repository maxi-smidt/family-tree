import { useMemberStore } from "@/hooks/useMemberStore";
import { useWorkspaceNavStore } from "@/hooks/useWorkspaceNavStore";

/**
 * Narrow the tree to one person's ancestors, descendants and partners. This
 * replaces whichever section or saved view was open.
 */
export function showOnlyBranch(memberId: string): Promise<void> {
  useWorkspaceNavStore.getState().selectExplore();
  return useMemberStore.getState().setFocusRoot(memberId);
}

/** Leave a branch, section or saved view for the whole family. */
export function showWholeFamily(): Promise<void> {
  useWorkspaceNavStore.getState().selectExplore();
  return useMemberStore.getState().exitFocus();
}
