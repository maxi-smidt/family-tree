import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { birthYears, peopleIn, type PeopleTableRow } from "./peopleTable";

/** The name of a group: its surname, birthplace or generation. */
function useGroupLabel(row: PeopleTableRow): string {
  const { t } = useTranslation(undefined, {
    keyPrefix: "list-view.view.group",
  });
  const value = row.getValue(row.groupingColumnId!);
  switch (row.groupingColumnId) {
    case "generation":
      return value === undefined
        ? t("no-generation")
        : t("generation", { number: value });
    case "birthplace":
      return value === undefined ? t("no-birthplace") : String(value);
    default:
      return value === undefined ? t("no-surname") : String(value);
  }
}

/** Opens and closes a group; says who is in it. */
export function ListGroupHeader({
  row,
  className,
}: {
  row: PeopleTableRow;
  className?: string;
}) {
  const { t } = useTranslation(undefined, {
    keyPrefix: "list-view.view.group",
  });
  const label = useGroupLabel(row);
  const people = peopleIn(row);
  const years = birthYears(people);
  const open = row.getIsExpanded();
  return (
    <button
      type="button"
      aria-expanded={open}
      className={cn(
        "flex items-center gap-2 rounded-sm text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        className,
      )}
      onClick={() => row.toggleExpanded()}
    >
      <ChevronRight
        aria-hidden="true"
        className={cn(
          "size-4 shrink-0 text-muted-foreground transition-transform",
          open && "rotate-90",
        )}
      />
      <span className="truncate font-semibold">{label}</span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {t("people", { count: people.length })}
        {years &&
          ` · ${
            years[0] === years[1]
              ? t("born-year", { year: years[0] })
              : t("born-years", { from: years[0], to: years[1] })
          }`}
      </span>
    </button>
  );
}
