import { useTabPreferences } from "@/hooks/useTabPreferences";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { filterViewsByRestrictions } from "@/lib/contentRestrictions";
import {
  ACCOUNT_VIEWS,
  DATABASE_MANAGEMENT_VIEW,
  TREE_VIEW,
  resolveTabs,
  type ViewId,
} from "@/lib/tabs";

// Views that stay reachable when no workspace is open: the first-run tree
// placeholder plus everything that doesn't need a workspace.
export const NO_TREE_VIEWS: ViewId[] = [
  TREE_VIEW,
  DATABASE_MANAGEMENT_VIEW,
  ...ACCOUNT_VIEWS,
];

/**
 * The views the current user can open right now, in their preferred order,
 * after applying hidden-tab preferences and the open workspace's content
 * restrictions. The account pages can't be hidden. Shared by the left navigation and MainPanel.
 */
export function useVisibleViews() {
  const order = useTabPreferences((s) => s.order);
  const hidden = useTabPreferences((s) => s.hidden);
  const loaded = useTabPreferences((s) => s.loaded);
  const selectedTree = useWorkspaceStore((s) => s.selectedTree);
  const restrictions = selectedTree?.restrictions ?? [];

  const { visible: allVisible } = resolveTabs(order, hidden);
  const visible = selectedTree
    ? [...filterViewsByRestrictions(allVisible, restrictions), ...ACCOUNT_VIEWS]
    : NO_TREE_VIEWS;

  return {
    visible,
    loaded,
    galleryAvailable: !restrictions.includes("gallery"),
    documentsAvailable: !restrictions.includes("sources"),
  };
}
