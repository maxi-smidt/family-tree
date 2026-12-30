import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { MemberAvatar } from "@/components/shared/MemberAvatar";
import { cn } from "@/lib/utils";
import { isDeceased } from "@/types/member";
import { formatDate as formatLocaleDate, getYear } from "@/utils/dateUtils";
import { birthNameContext } from "@/utils/memberUtils";
import { openMember } from "@/utils/openMember";
import type { ListColumnId } from "./columns";
import type { PersonRow } from "./peopleTable";

/** The years every lifespan bar is drawn against. */
export interface LifespanAxis {
  start: number;
  end: number;
}

export const formatDate = (value: string | null | undefined) =>
  value ? formatLocaleDate(value) || value : "—";

export const listName = ({ member }: PersonRow) =>
  [member.academicTitle, member.firstName, member.lastName]
    .filter(Boolean)
    .join(" ");

interface MemberCellProps {
  person: PersonRow;
  columnId: ListColumnId;
  /** Without a photo column, the name columns carry the portrait. */
  withPortrait: boolean;
  lifespanAxis: LifespanAxis;
  /** While editing, a click on the name must not open the person. */
  editable?: boolean;
  /** Takes the place of the part of the name being edited. */
  editing?: { field: ListColumnId; input: ReactNode } | null;
}

/** What one column shows about a person. */
export function MemberCell({
  person,
  columnId,
  withPortrait,
  lifespanAxis,
  editable = false,
  editing = null,
}: MemberCellProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  const { t: tCommon } = useTranslation(undefined, { keyPrefix: "common" });
  const { member, age, atDeath } = person;

  const namePart = (field: "firstName" | "lastName") =>
    editing?.field === field ? (
      editing.input
    ) : (
      <span data-field={field} className={cn(editing && "truncate")}>
        {member[field]}
      </span>
    );

  switch (columnId) {
    case "name":
      return (
        <span className="flex items-center gap-3">
          {withPortrait && <MemberAvatar member={member} size="sm" />}
          <span className="flex min-w-0 flex-col">
            {editable ? (
              <span
                className={cn(
                  "font-semibold",
                  editing ? "flex items-center gap-1" : "truncate",
                )}
              >
                {member.academicTitle && `${member.academicTitle} `}
                {namePart("firstName")} {namePart("lastName")}
              </span>
            ) : (
              <button
                type="button"
                className="truncate text-left font-semibold hover:underline focus-visible:underline focus-visible:outline-none"
                onClick={() => openMember(member.id)}
              >
                {listName(person)}
              </button>
            )}
            <span className="truncate text-xs text-muted-foreground">
              {member.maidenName
                ? tCommon("nee", {
                    name: member.maidenName,
                    context: birthNameContext(member.gender),
                  })
                : isDeceased(member)
                  ? t("status.deceased")
                  : t("status.alive")}
            </span>
          </span>
        </span>
      );
    case "lifespan": {
      const birthYear = getYear(member.date.birth);
      if (birthYear === null || age === null) {
        return <span className="text-muted-foreground">—</span>;
      }
      const span = Math.max(1, lifespanAxis.end - lifespanAxis.start);
      const endYear = getYear(member.date.death) ?? lifespanAxis.end;
      const left = ((birthYear - lifespanAxis.start) / span) * 100;
      const width = Math.max(1, ((endYear - birthYear) / span) * 100);
      return (
        <span className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="relative h-1.5 w-32 min-w-0 shrink rounded-full bg-muted"
          >
            <span
              className={`absolute inset-y-0 rounded-full ${
                atDeath ? "bg-edge" : "bg-primary"
              }`}
              style={{ left: `${left}%`, width: `${width}%` }}
            />
          </span>
          <span
            className="text-[12.5px] text-muted-foreground tabular-nums"
            title={atDeath ? t("age-at-death") : undefined}
          >
            {atDeath
              ? t("lifespan-died", { count: age })
              : t("lifespan-age", { count: age })}
          </span>
        </span>
      );
    }
    case "photo":
      return <MemberAvatar member={member} size="sm" />;
    case "firstName":
      return (
        <span className="flex items-center gap-3">
          {withPortrait && <MemberAvatar member={member} size="sm" />}
          {editing?.input ?? (
            <span className="truncate font-semibold">{member.firstName}</span>
          )}
        </span>
      );
    case "lastName":
      return member.lastName;
    case "maidenName":
      return member.maidenName || "—";
    case "gender":
      return (
        <span className="inline-flex items-center gap-2 text-muted-foreground capitalize">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${
              member.gender === "m"
                ? "bg-gender-m"
                : member.gender === "f"
                  ? "bg-gender-f"
                  : "bg-gender-o"
            }`}
          />
          {tCommon(`gender.${member.gender ?? "unset"}`)}
        </span>
      );
    case "birth":
      return formatDate(member.date.birth);
    case "death":
      return formatDate(member.date.death);
    case "birthplace":
      return member.birthplace || "—";
    case "hometown":
      return member.hometown || "—";
    case "cemetery":
      return member.cemetery || "—";
    case "age":
      if (age === null) return "—";
      return (
        <span title={atDeath ? t("age-at-death") : undefined}>
          {age}
          {atDeath ? " †" : ""}
        </span>
      );
    case "childrenCount":
      return person.childrenCount;
    case "generation":
      return person.generation ?? "—";
    case "status":
      return (
        <Badge
          variant={isDeceased(member) ? "secondary" : "outline"}
          className="text-xs font-normal"
        >
          {isDeceased(member) ? t("status.deceased") : t("status.alive")}
        </Badge>
      );
  }
}
