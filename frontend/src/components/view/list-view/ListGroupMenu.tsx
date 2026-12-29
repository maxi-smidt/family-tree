import { useTranslation } from "react-i18next";
import { ChevronsDownUp, ChevronsUpDown, Rows3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { COLUMN_TITLE_KEYS, GROUP_BY_IDS, type ListGroupBy } from "./columns";

interface ListGroupMenuProps {
  groupBy: ListGroupBy | null;
  onChange: (groupBy: ListGroupBy | null) => void;
  onExpandAll: (expanded: boolean) => void;
}

export function ListGroupMenu({
  groupBy,
  onChange,
  onExpandAll,
}: ListGroupMenuProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(groupBy && "border-primary/40 bg-primary-soft")}
          aria-label={
            groupBy
              ? t("group.by", { column: t(COLUMN_TITLE_KEYS[groupBy]) })
              : undefined
          }
        >
          <Rows3 />
          {groupBy ? t(COLUMN_TITLE_KEYS[groupBy]) : t("group.button")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={groupBy ?? "none"}
          onValueChange={(value) =>
            onChange(value === "none" ? null : (value as ListGroupBy))
          }
        >
          <DropdownMenuRadioItem value="none">
            {t("group.none")}
          </DropdownMenuRadioItem>
          {GROUP_BY_IDS.map((id) => (
            <DropdownMenuRadioItem key={id} value={id}>
              {t(COLUMN_TITLE_KEYS[id])}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {groupBy && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onExpandAll(true)}>
              <ChevronsUpDown />
              {t("group.expand-all")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onExpandAll(false)}>
              <ChevronsDownUp />
              {t("group.collapse-all")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
