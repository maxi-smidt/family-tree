import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  ImageDown,
  Loader2,
  Minus,
  Network,
  Plus,
  SquareDashedMousePointer,
  UnfoldVertical,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFamilyTreeSettings } from "@/hooks/useFamilyTreeSettings";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useTreeExport } from "@/hooks/useTreeExport";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { PARENT_RELATION_TYPE } from "@/types/member";
import { isAllGenerations, stepNeighborhoodDepth } from "@/types/savedView";
import { resolveRelationLabel } from "@/utils/relationLabelUtils";

const MAX_COUNTED_GENERATIONS = 10;

/** Several of the switches are usually flipped in one go. */
const keepOpen = (event: Event) => event.preventDefault();

interface CanvasViewMenuProps {
  /** Only what changes nothing: the minimap and the image export. */
  readOnly?: boolean;
  isSelectionMode?: boolean;
  onToggleSelectionMode?: () => void;
  onRearrange?: () => void;
}

/**
 * The toolbar's "View" menu: what the canvas shows, and the tools that are
 * needed too rarely to have a button of their own.
 */
export const CanvasViewMenu = ({
  readOnly = false,
  isSelectionMode = false,
  onToggleSelectionMode,
  onRearrange,
}: CanvasViewMenuProps) => {
  const { t } = useTranslation(undefined, { keyPrefix: "tree-view.controls" });
  const { t: tRelation } = useTranslation(undefined, {
    keyPrefix: "common.relation-types",
  });
  const [isArrangeDialogOpen, setIsArrangeDialogOpen] = useState(false);
  const {
    showMinimap,
    setShowMinimap,
    isLockedScreen,
    setIsLockedScreen,
    isDiseaseMode,
    setIsDiseaseMode,
    showTaskIndicators,
    setShowTaskIndicators,
    visibleRelationTypes,
    toggleRelationType,
  } = useFamilyTreeSettings();
  const relationTypes = useWorkspaceStore((s) => s.relationTypes);
  const restrictions = useWorkspaceStore((s) => s.selectedTree?.restrictions);
  const {
    members,
    batchSetCollapsed,
    isLayouting,
    windowed,
    neighborhoodUp,
    neighborhoodDown,
    setNeighborhoodDepth,
  } = useMemberStore();
  const { exportImage, isExporting } = useTreeExport();
  const collapsed = members.filter((member) => member.isCollapsed);

  const changeGenerations = (delta: 1 | -1) => (event: Event) => {
    event.preventDefault();
    void setNeighborhoodDepth(
      stepNeighborhoodDepth(neighborhoodUp, delta, MAX_COUNTED_GENERATIONS),
      stepNeighborhoodDepth(neighborhoodDown, delta, MAX_COUNTED_GENERATIONS),
    );
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="gap-1 rounded-full px-3 text-muted-foreground hover:bg-accent hover:text-foreground dark:hover:bg-accent"
          >
            {t("view")}
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" className="w-64">
          <DropdownMenuLabel>{t("show")}</DropdownMenuLabel>
          <DropdownMenuCheckboxItem
            checked={showMinimap}
            onCheckedChange={setShowMinimap}
            onSelect={keepOpen}
          >
            {t("minimap")}
          </DropdownMenuCheckboxItem>
          {!readOnly && (
            <>
              <DropdownMenuCheckboxItem
                checked={isDiseaseMode}
                onCheckedChange={setIsDiseaseMode}
                onSelect={keepOpen}
              >
                {t("conditions")}
              </DropdownMenuCheckboxItem>
              {!restrictions?.includes("tasks") && (
                <DropdownMenuCheckboxItem
                  checked={showTaskIndicators}
                  onCheckedChange={setShowTaskIndicators}
                  onSelect={keepOpen}
                >
                  {t("open-tasks")}
                </DropdownMenuCheckboxItem>
              )}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger inset>
                  {t("relations")}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-56">
                  {relationTypes.map((type) => (
                    <DropdownMenuCheckboxItem
                      key={type.id}
                      checked={visibleRelationTypes.includes(type.id)}
                      onCheckedChange={() => toggleRelationType(type.id)}
                      onSelect={keepOpen}
                      disabled={type.id === PARENT_RELATION_TYPE}
                    >
                      {resolveRelationLabel(type, tRelation)}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {windowed && (
                <>
                  <DropdownMenuItem
                    onSelect={changeGenerations(1)}
                    disabled={
                      isAllGenerations(neighborhoodUp) &&
                      isAllGenerations(neighborhoodDown)
                    }
                  >
                    <Plus />
                    {t("more-generations")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={changeGenerations(-1)}
                    disabled={neighborhoodUp <= 1 && neighborhoodDown <= 1}
                  >
                    <Minus />
                    {t("fewer-generations")}
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem
                onSelect={() =>
                  void batchSetCollapsed(
                    collapsed.map(({ id }) => ({ id, isCollapsed: false })),
                  )
                }
                disabled={collapsed.length === 0}
              >
                <UnfoldVertical />
                {t("expand-all-children")}
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          {!readOnly && (
            <>
              <DropdownMenuCheckboxItem
                checked={isLockedScreen}
                onCheckedChange={setIsLockedScreen}
                onSelect={keepOpen}
              >
                {t("lock-canvas")}
              </DropdownMenuCheckboxItem>
              <DropdownMenuItem
                onSelect={onToggleSelectionMode}
                disabled={
                  isSelectionMode || isLockedScreen || members.length === 0
                }
              >
                <SquareDashedMousePointer />
                {t("enable-selection-mode")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => setIsArrangeDialogOpen(true)}
                disabled={isLockedScreen || isLayouting}
              >
                {isLayouting ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Network />
                )}
                {t("arrange-members")}
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem
            onSelect={() => void exportImage()}
            disabled={isExporting}
          >
            {isExporting ? <Loader2 className="animate-spin" /> : <ImageDown />}
            {t("export-image")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog
        open={isArrangeDialogOpen}
        onOpenChange={setIsArrangeDialogOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("arrange-confirm-title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("arrange-confirm-description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("arrange-confirm-cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={onRearrange}
              disabled={isLockedScreen || isLayouting}
            >
              {t("arrange-confirm-confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
