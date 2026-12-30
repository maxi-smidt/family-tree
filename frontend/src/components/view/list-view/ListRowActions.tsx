import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Eye, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Member } from "@/types/member";
import { openMember } from "@/utils/openMember";

interface ListRowActionsProps {
  member: Member;
  canWrite: boolean;
  onDelete: (member: Member) => void;
}

/** The "⋯" menu at the end of a person's row. */
export function ListRowActions({
  member,
  canWrite,
  onDelete,
}: ListRowActionsProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  // The menu holds the focus while it closes, so the panel opens after that.
  const chosenMode = useRef<"view" | "edit" | null>(null);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm">
          <span className="sr-only">{t("menu.trigger")}</span>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={() => {
          if (chosenMode.current)
            openMember(member.id, { mode: chosenMode.current });
          chosenMode.current = null;
        }}
      >
        <DropdownMenuLabel>{t("menu.actions")}</DropdownMenuLabel>
        <DropdownMenuItem
          onSelect={() => {
            chosenMode.current = "view";
          }}
        >
          <Eye />
          {t("menu.details")}
        </DropdownMenuItem>
        {canWrite && (
          <>
            <DropdownMenuItem
              onSelect={() => {
                chosenMode.current = "edit";
              }}
            >
              <Pencil />
              {t("menu.edit")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onDelete(member)}
            >
              <Trash2 />
              {t("menu.delete")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
