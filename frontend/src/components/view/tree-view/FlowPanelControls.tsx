import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CanvasViewMenu } from "@/components/view/tree-view/CanvasViewMenu";
import {
  ToolbarButton,
  ToolbarGroup,
  ToolbarSeparator,
} from "@/components/view/tree-view/CanvasToolbar";
import {
  Maximize,
  Minus,
  Plus,
  Redo2,
  Route,
  SquareDashedMousePointer,
  Undo2,
  UserPlus,
} from "lucide-react";
import { useFamilyTreeSettings } from "@/hooks/useFamilyTreeSettings";
import { useReactFlow } from "@xyflow/react";
import { useTranslation } from "react-i18next";
import { useMemberStore } from "@/hooks/useMemberStore";
import { NODE_HEIGHT, NODE_WIDTH } from "@/constants";
import { createMember, type Member } from "@/types/member";
import { fitViewToAllNodes } from "@/utils/flowFit";
import { ShortcutHint } from "@/components/ui/shortcut-hint";
import { useTreeNavigationShortcuts } from "@/hooks/useTreeNavigationShortcuts";
import { reportSaveError } from "@/lib/saveError";

type Props = {
  /** For people who can't edit: moving around, and what changes nothing. */
  navigationOnly?: boolean;
  isConnectionMode?: boolean;
  connectionDisabled?: boolean;
  onToggleConnectionMode?: () => void;
  isSelectionMode?: boolean;
  onToggleSelectionMode?: () => void;
  onCreateNewMember?: (member: Member) => void;
  onRearrange?: () => void;
};

/**
 * The canvas toolbar: only what is needed all the time. Everything else is in
 * its "View" menu, or in the `SelectionBar` while someone is selected.
 */
export const FlowPanelControls = ({
  navigationOnly = false,
  isConnectionMode = false,
  connectionDisabled = false,
  onToggleConnectionMode,
  isSelectionMode = false,
  onToggleSelectionMode,
  onCreateNewMember,
  onRearrange,
}: Props) => {
  const { t } = useTranslation(undefined, {
    keyPrefix: "tree-view.controls",
  });
  const reactFlow = useReactFlow();
  useTreeNavigationShortcuts(reactFlow);
  const undo = useMemberStore((s) => s.undo);
  const redo = useMemberStore((s) => s.redo);
  const undoStack = useMemberStore((s) => s.undoStack);
  const redoStack = useMemberStore((s) => s.redoStack);
  const hasPeople = useMemberStore((s) => s.members.length > 0);
  const isLockedScreen = useFamilyTreeSettings((s) => s.isLockedScreen);

  const addPerson = () => {
    const BOTTOM_MARGIN = 50;
    const point = reactFlow.screenToFlowPosition({
      x: window.innerWidth / 2,
      y: window.innerHeight - BOTTOM_MARGIN - NODE_HEIGHT,
    });
    onCreateNewMember?.(
      createMember({ x: point.x - NODE_WIDTH / 2, y: point.y }),
    );
  };

  return (
    <>
      {!navigationOnly && (
        <ToolbarGroup>
          <Tooltip>
            <TooltipTrigger asChild>
              <ToolbarButton
                onClick={() => void reportSaveError(undo())}
                disabled={undoStack.length === 0}
                aria-label={t("undo")}
              >
                <Undo2 />
              </ToolbarButton>
            </TooltipTrigger>
            <TooltipContent side="top">{t("undo")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <ToolbarButton
                onClick={() => void reportSaveError(redo())}
                disabled={redoStack.length === 0}
                aria-label={t("redo")}
              >
                <Redo2 />
              </ToolbarButton>
            </TooltipTrigger>
            <TooltipContent side="top">{t("redo")}</TooltipContent>
          </Tooltip>
        </ToolbarGroup>
      )}
      {!navigationOnly && <ToolbarSeparator />}

      <ToolbarGroup>
        <Tooltip>
          <TooltipTrigger asChild>
            <ToolbarButton
              onClick={() => reactFlow.zoomIn()}
              aria-label={t("zoom-in")}
              shortcut="zoom-in"
            >
              <Plus />
            </ToolbarButton>
          </TooltipTrigger>
          <TooltipContent side="top">
            {t("zoom-in")} <ShortcutHint shortcut="zoom-in" />
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <ToolbarButton
              onClick={() => reactFlow.zoomOut()}
              aria-label={t("zoom-out")}
              shortcut="zoom-out"
            >
              <Minus />
            </ToolbarButton>
          </TooltipTrigger>
          <TooltipContent side="top">
            {t("zoom-out")} <ShortcutHint shortcut="zoom-out" />
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <ToolbarButton
              onClick={() => fitViewToAllNodes(reactFlow)}
              aria-label={t("fit-view")}
            >
              <Maximize />
            </ToolbarButton>
          </TooltipTrigger>
          <TooltipContent side="top">
            {t("fit-view")}
            <p className="mt-1 opacity-70">{t("keyboard-navigation-hint")}</p>
          </TooltipContent>
        </Tooltip>
      </ToolbarGroup>
      <ToolbarSeparator />

      <ToolbarGroup>
        {!navigationOnly && (
          <Tooltip>
            <TooltipTrigger asChild>
              <ToolbarButton
                onClick={addPerson}
                disabled={isLockedScreen}
                aria-label={t("add-person")}
                shortcut="new-person"
                className="text-primary hover:bg-primary-soft hover:text-primary dark:hover:bg-primary-soft"
              >
                <UserPlus />
              </ToolbarButton>
            </TooltipTrigger>
            <TooltipContent side="top">
              {t("add-person")} <ShortcutHint shortcut="new-person" />
            </TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <ToolbarButton
              active={isConnectionMode}
              onClick={onToggleConnectionMode}
              disabled={connectionDisabled || !onToggleConnectionMode}
              aria-label={
                isConnectionMode
                  ? t("disable-connection-mode")
                  : t("enable-connection-mode")
              }
            >
              <Route />
            </ToolbarButton>
          </TooltipTrigger>
          <TooltipContent side="top">
            {isConnectionMode
              ? t("disable-connection-mode")
              : t("enable-connection-mode")}
          </TooltipContent>
        </Tooltip>
        {!navigationOnly && (
          <Tooltip>
            <TooltipTrigger asChild>
              <ToolbarButton
                active={isSelectionMode}
                onClick={onToggleSelectionMode}
                disabled={isLockedScreen || !hasPeople}
                aria-label={t("enable-selection-mode")}
              >
                <SquareDashedMousePointer />
              </ToolbarButton>
            </TooltipTrigger>
            <TooltipContent side="top">
              {t("enable-selection-mode")}
            </TooltipContent>
          </Tooltip>
        )}
      </ToolbarGroup>

      <ToolbarSeparator />

      <CanvasViewMenu readOnly={navigationOnly} onRearrange={onRearrange} />
    </>
  );
};
