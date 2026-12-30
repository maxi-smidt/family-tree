import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Camera, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { MemberAvatar } from "@/components/shared/MemberAvatar";
import { useGeocodeStore } from "@/hooks/useGeocodeStore";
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
  /** Whether the portrait can be changed, by a double-click on it. */
  portraitEditable?: boolean;
  /** Takes the place of the portrait or the part of the name being edited. */
  editing?: { field: ListColumnId; input: ReactNode } | null;
}

/** A place, and while editing whether the map knows it. */
function Place({ name, withPin }: { name: string | null; withPin: boolean }) {
  const { t: tGeocode } = useTranslation(undefined, {
    keyPrefix: "common.geocode",
  });
  const spot = useGeocodeStore((s) => (name ? s.coords.get(name) : undefined));
  if (!name) return "—";
  if (!withPin || !spot) return name;
  const label = spot.resolved
    ? spot.displayName || tGeocode("found")
    : tGeocode("not-found");
  const Icon = spot.resolved ? MapPin : AlertCircle;
  return (
    <span className="flex items-center gap-1.5">
      <span className="truncate">{name}</span>
      <span title={label} className="shrink-0">
        <Icon
          role="img"
          aria-label={label}
          className={cn(
            "size-3.5",
            spot.resolved ? "text-muted-foreground" : "text-amber-600",
          )}
        />
      </span>
    </span>
  );
}

/** What one column shows about a person. */
export function MemberCell({
  person,
  columnId,
  withPortrait,
  lifespanAxis,
  editable = false,
  portraitEditable = false,
  editing = null,
}: MemberCellProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  const { t: tCommon } = useTranslation(undefined, { keyPrefix: "common" });
  const { t: tEdit } = useTranslation(undefined, {
    keyPrefix: "sheet.edit-mode",
  });
  const { member, age, atDeath } = person;

  const namePart = (field: "firstName" | "lastName") =>
    editing?.field === field ? (
      editing.input
    ) : (
      <span data-field={field} className={cn(editing && "truncate")}>
        {member[field]}
      </span>
    );

  const portrait =
    editing?.field === "photo" ? (
      editing.input
    ) : portraitEditable ? (
      <span
        data-field="photo"
        title={tEdit("avatar-change")}
        className="group/portrait relative inline-grid shrink-0 rounded-full"
      >
        <MemberAvatar member={member} size="sm" />
        <span className="absolute inset-0 grid place-items-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover/portrait:opacity-100">
          <Camera aria-hidden="true" className="size-4" />
        </span>
      </span>
    ) : (
      <MemberAvatar member={member} size="sm" />
    );

  switch (columnId) {
    case "name":
      return (
        <span className="flex items-center gap-3">
          {withPortrait && portrait}
          <span className="flex min-w-0 flex-col">
            {editable ? (
              <span
                className={cn(
                  "font-semibold",
                  editing && editing.field !== "photo"
                    ? "flex items-center gap-1"
                    : "truncate",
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
      return portrait;
    case "firstName":
      return (
        <span className="flex items-center gap-3">
          {withPortrait && portrait}
          {editing?.field === "firstName" ? (
            editing.input
          ) : (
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
      return <Place name={member.birthplace} withPin={editable} />;
    case "hometown":
      return <Place name={member.hometown} withPin={editable} />;
    case "cemetery":
      return <Place name={member.cemetery} withPin={editable} />;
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
