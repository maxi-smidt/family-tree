import { useState } from "react";
import type { Node } from "@xyflow/react";
import { useTranslation } from "react-i18next";
import {
  FolderPlus,
  FoldVertical,
  GitFork,
  UnfoldVertical,
  UserMinus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { memberFullName } from "@/components/shared/MemberChip";
import { ToolbarSeparator } from "@/components/view/tree-view/CanvasToolbar";
import { CreateSectionDialog } from "@/components/view/tree-view/nav/CreateSectionDialog";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import type { Member } from "@/types/member";
import { showOnlyBranch } from "@/utils/memberBranch";

interface SelectionBarProps {
  selectedNodes: Node[];
  onRemove: (members: Member[]) => void;
  onClear: () => void;
}

/**
 * What can be done with the selected people, in words, above the toolbar.
 * Only there while someone is selected, so the toolbar itself never changes.
 */
export const SelectionBar = ({
  selectedNodes,
  onRemove,
  onClear,
}: SelectionBarProps) => {
  const { t } = useTranslation(undefined, { keyPrefix: "tree-view.selection" });
  const [isCreateSectionOpen, setIsCreateSectionOpen] = useState(false);
  const members = useMemberStore((s) => s.members);
  const branchRootId = useMemberStore((s) => s.branchRootId);
  const batchSetCollapsed = useMemberStore((s) => s.batchSetCollapsed);
  const canCreateSections = useWorkspaceStore(
    (s) =>
      s.selectedTree?.can_create_sections ?? s.selectedTree?.role === "owner",
  );

  const selectedIds = new Set(selectedNodes.map((node) => node.id));
  const selected = members.filter((member) => selectedIds.has(member.id));
  if (selected.length === 0) return null;

  const only = selected.length === 1 ? selected[0] : null;
  const parentIds = new Set(
    members.flatMap((m) => [
      m.parents.paternalParent,
      m.parents.maternalParent,
    ]),
  );
  const collapsed = selected.filter((member) => member.isCollapsed);
  const collapsible = selected.filter(
    (member) => !member.isCollapsed && parentIds.has(member.id),
  );
  const setCollapsed = (people: Member[], isCollapsed: boolean) =>
    void batchSetCollapsed(people.map(({ id }) => ({ id, isCollapsed })));

  return (
    <div
      role="toolbar"
      aria-label={t("actions")}
      className="flex flex-wrap items-center justify-center gap-0.5 rounded-[1.375rem] border bg-card p-1 shadow-lg"
    >
      <span className="max-w-48 truncate px-3 text-sm font-semibold">
        {only
          ? memberFullName(only)
          : t("selected-count", { count: selected.length })}
      </span>
      <ToolbarSeparator />
      {only && branchRootId !== only.id && (
        <Button
          variant="ghost"
          className="rounded-full"
          onClick={() => {
            onClear();
            void showOnlyBranch(only.id);
          }}
        >
          <GitFork />
          {t("show-branch")}
        </Button>
      )}
      {collapsible.length > 0 && (
        <Button
          variant="ghost"
          className="rounded-full"
          onClick={() => setCollapsed(collapsible, true)}
        >
          <FoldVertical />
          {t("collapse-children")}
        </Button>
      )}
      {collapsed.length > 0 && (
        <Button
          variant="ghost"
          className="rounded-full"
          onClick={() => setCollapsed(collapsed, false)}
        >
          <UnfoldVertical />
          {t("expand-children")}
        </Button>
      )}
      {only && canCreateSections && (
        <Button
          variant="ghost"
          className="rounded-full"
          onClick={() => setIsCreateSectionOpen(true)}
        >
          <FolderPlus />
          {t("create-section")}
        </Button>
      )}
      <Button
        variant="ghost"
        className="rounded-full text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/15"
        onClick={() => onRemove(selected)}
      >
        <UserMinus />
        {t("remove")}
      </Button>
      <ToolbarSeparator />
      <Button
        variant="ghost"
        size="icon"
        className="rounded-full text-muted-foreground"
        aria-label={t("clear")}
        title={t("clear")}
        onClick={onClear}
      >
        <X />
      </Button>
      <CreateSectionDialog
        open={isCreateSectionOpen}
        onOpenChange={setIsCreateSectionOpen}
        initialRootMemberId={only?.id ?? null}
      />
    </div>
  );
};
