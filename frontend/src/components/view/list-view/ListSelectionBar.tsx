import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Download, FolderPlus, UserMinus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { useDeferredStoreLoad } from "@/hooks/useDeferredStoreLoad";
import { useSectionStore } from "@/hooks/useSectionStore";
import type { SectionDB } from "@/types/section";

interface ListSelectionBarProps {
  selectedIds: string[];
  canWrite: boolean;
  onExport: () => void;
  onRemove: () => void;
  onClear: () => void;
}

/** What can be done with the people ticked in the list, floating above it. */
export function ListSelectionBar({
  selectedIds,
  canWrite,
  onExport,
  onRemove,
  onClear,
}: ListSelectionBarProps) {
  const { t } = useTranslation(undefined, {
    keyPrefix: "list-view.view.selection",
  });
  const sections = useSectionStore((s) => s.sections);
  const initialized = useSectionStore((s) => s.initialized);
  const refreshSections = useSectionStore((s) => s.refreshSections);
  const addMembersToSection = useSectionStore((s) => s.addMembersToSection);
  useDeferredStoreLoad(initialized || !canWrite, refreshSections);
  const [saving, setSaving] = useState(false);
  const writable = sections.filter((section) => section.can_write);

  const addToSection = async (section: SectionDB) => {
    setSaving(true);
    try {
      const count = await addMembersToSection(selectedIds, section.id);
      toast.success(
        count > 0
          ? t("added", { count, name: section.name })
          : t("already-in", { name: section.name }),
      );
      onClear();
    } catch {
      toast.error(t("add-error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="toolbar"
      aria-label={t("actions")}
      className="flex items-center gap-0.5 rounded-[1.375rem] border bg-card p-1 whitespace-nowrap shadow-lg"
    >
      <span
        aria-live="polite"
        className="px-3 text-sm font-semibold tabular-nums"
      >
        {t("count", { count: selectedIds.length })}
      </span>
      <Separator
        orientation="vertical"
        className="mx-1 data-[orientation=vertical]:h-5"
      />
      {canWrite && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="rounded-full" disabled={saving}>
              <FolderPlus />
              {t("add-to-section")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" className="max-h-72 overflow-y-auto">
            {writable.length === 0 && (
              <DropdownMenuItem disabled>{t("no-sections")}</DropdownMenuItem>
            )}
            {writable.map((section) => (
              <DropdownMenuItem
                key={section.id}
                onSelect={() => void addToSection(section)}
              >
                {section.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Button variant="ghost" className="rounded-full" onClick={onExport}>
        <Download />
        {t("export")}
      </Button>
      {canWrite && (
        <Button
          variant="ghost"
          className="rounded-full text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/15"
          onClick={onRemove}
        >
          <UserMinus />
          {t("remove")}
        </Button>
      )}
      <Separator
        orientation="vertical"
        className="mx-1 data-[orientation=vertical]:h-5"
      />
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
    </div>
  );
}
