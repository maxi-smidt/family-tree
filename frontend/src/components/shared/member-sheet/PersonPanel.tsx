import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useActiveViewStore } from "@/hooks/useActiveViewStore";
import { useFamilyTreeSettings } from "@/hooks/useFamilyTreeSettings";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useRetainedMember } from "@/hooks/useRetainedMember";
import { requestLocationReplace } from "@/hooks/useUrlLocation";
import { useVisibleViews } from "@/hooks/useVisibleViews";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { TREE_VIEW } from "@/lib/tabs";
import { canEditArea } from "@/utils/accessLevels";
import { showOnlyBranch } from "@/utils/memberBranch";
import {
  openMember,
  showBranchInTree,
  showMemberInTree,
} from "@/utils/openMember";
import { MemberSheet } from "./MemberSheet";

/**
 * The one panel that shows a person, on top of whichever page is open. The
 * sheet store says who it shows and the URL mirrors that (#1128), so a link
 * and Back/forward open and close it like a click does. Mounted by MainPanel
 * while someone is open.
 */
export default function PersonPanel() {
  const { t } = useTranslation();
  const workspace = useWorkspaceStore((s) => s.selectedTree);
  const isReady = useWorkspaceStore((s) => s.isReady);
  const workspaceId = workspace?.id;
  const memberId = useMemberSheetStore((s) =>
    workspaceId ? (s.openSheets[workspaceId]?.memberId ?? null) : null,
  );
  const clearOpenSheet = useMemberSheetStore((s) => s.clearOpenSheet);
  const member = useRetainedMember(memberId);
  const windowed = useMemberStore((s) => s.windowed);
  const branchRootId = useMemberStore((s) => s.branchRootId);
  const focusPending = useMemberStore((s) => s.focusPending);
  const onTree = useActiveViewStore((s) => s.activeView === TREE_VIEW);
  const isCanvasLocked = useFamilyTreeSettings((s) => s.isLockedScreen);
  const { visible } = useVisibleViews();

  // Only part of a large tree is loaded. Load the part around a person who
  // isn't in it, and drop one the viewer can't reach with a toast instead of
  // leaving a broken URL behind.
  const requestedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!workspaceId || !memberId || member || !isReady || focusPending) return;
    if (windowed && requestedRef.current !== memberId) {
      requestedRef.current = memberId;
      requestLocationReplace();
      void showOnlyBranch(memberId);
      return;
    }
    toast.error(t("hooks.url-location.member-unavailable"));
    requestLocationReplace();
    clearOpenSheet(workspaceId);
  }, [
    clearOpenSheet,
    focusPending,
    isReady,
    member,
    memberId,
    t,
    windowed,
    workspaceId,
  ]);

  return (
    <MemberSheet
      isOpen={!!member}
      member={member}
      // Locking the canvas also guards the people on it.
      canEdit={canEditArea(workspace, "tree") && !(onTree && isCanvasLocked)}
      onOpenMember={(id) => openMember(id, { locate: true })}
      onShowInTree={
        member && !onTree && visible.includes(TREE_VIEW)
          ? () => showMemberInTree(member.id)
          : undefined
      }
      onShowBranch={
        member && branchRootId !== member.id && visible.includes(TREE_VIEW)
          ? () => showBranchInTree(member.id)
          : undefined
      }
    />
  );
}
