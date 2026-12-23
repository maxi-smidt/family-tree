import { useActiveViewStore } from "@/hooks/useActiveViewStore";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useNavigationStore } from "@/hooks/useNavigationStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { TREE_VIEW } from "@/lib/tabs";
import { showOnlyBranch } from "@/utils/memberBranch";
import type { MemberSheetState } from "@/utils/memberSheetState";

interface OpenMemberOptions {
  tab?: MemberSheetState["tab"];
  mode?: MemberSheetState["mode"];
  /** On the tree, also bring their card into view. */
  locate?: boolean;
}

/**
 * Open a person in the person panel, on top of the page the user is on. Every
 * place that shows a person goes through here, so they all behave the same.
 */
export function openMember(
  memberId: string,
  { tab = "overview", mode = "view", locate = false }: OpenMemberOptions = {},
) {
  const workspaceId = useWorkspaceStore.getState().selectedTree?.id;
  if (!workspaceId) return;
  useMemberSheetStore
    .getState()
    .setOpenSheet(workspaceId, { memberId, tab, mode });
  if (locate && useActiveViewStore.getState().activeView === TREE_VIEW) {
    useMemberStore.getState().setPendingLocateMemberId(memberId);
  }
}

/** Leave the current page for the tree, centred on this person. */
export function showMemberInTree(memberId: string) {
  useMemberStore.getState().setPendingLocateMemberId(memberId);
  useNavigationStore.getState().navigateTo(TREE_VIEW);
}

/** Go to the tree and show only this person's branch there. */
export function showBranchInTree(memberId: string) {
  const workspaceId = useWorkspaceStore.getState().selectedTree?.id;
  if (!workspaceId) return;
  // The panel would cover the branch the user wants to see.
  useMemberSheetStore.getState().clearOpenSheet(workspaceId);
  void showOnlyBranch(memberId);
  useNavigationStore.getState().navigateTo(TREE_VIEW);
}

/** Whether the person panel is open right now. */
export function isMemberPanelOpen(): boolean {
  const workspaceId = useWorkspaceStore.getState().selectedTree?.id;
  return Boolean(
    workspaceId && useMemberSheetStore.getState().openSheets[workspaceId],
  );
}
