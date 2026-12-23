import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MapPin } from "lucide-react";
import { FieldEvidence } from "@/components/shared/evidence/FieldEvidence";
import { MarkdownContent } from "@/components/shared/MarkdownContent";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useMemberLife } from "@/hooks/useMemberLife";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import type { CitableField } from "@/types/citation";
import { isDeceased, type Member, type PlaceLived } from "@/types/member";
import { formatDate } from "@/utils/dateUtils";
import { birthNameContext } from "@/utils/memberUtils";
import { ClampedText } from "./ClampedText";
import { PanelSection } from "./PanelSection";

type ShowOnMap = ((location: string) => void) | undefined;

/** A pin that opens the map at a place. */
function MapPinButton({
  location,
  onShowOnMap,
}: {
  location: string;
  onShowOnMap: ShowOnMap;
}) {
  const { t: tCommon } = useTranslation(undefined, { keyPrefix: "common" });
  if (!onShowOnMap) return null;
  const label = tCommon("location.show-on-map");
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className="shrink-0 text-muted-foreground"
      aria-label={`${label}: ${location}`}
      title={label}
      onClick={() => onShowOnMap(location)}
    >
      <MapPin aria-hidden="true" className="size-3.5" />
    </Button>
  );
}

function FactRow({
  label,
  children,
  detail,
  evidence,
  pin,
}: {
  label: string;
  children: ReactNode;
  detail?: ReactNode;
  evidence?: ReactNode;
  pin?: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto_auto] items-start gap-x-2.5 px-3.5 py-2.5 max-sm:grid-cols-[4.75rem_minmax(0,1fr)_auto]">
      <dt className="pt-px text-[13px] text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0">
        <div className="text-sm font-semibold break-words">{children}</div>
        {detail && (
          <div className="text-[13px] break-words text-muted-foreground">
            {detail}
          </div>
        )}
      </dd>
      {/* On a phone the evidence goes below, so long names keep their room. */}
      <dd className="m-0 flex min-h-5 items-center empty:hidden max-sm:col-start-2 max-sm:row-start-2 max-sm:mt-1">
        {evidence}
      </dd>
      <dd className="col-start-4 m-0 empty:hidden max-sm:col-start-3 max-sm:row-start-1">
        {pin}
      </dd>
    </div>
  );
}

/**
 * What is recorded about a person, one row per question: their name, birth,
 * death and burial, each with its date, place and evidence together. Whatever
 * isn't recorded is left out.
 */
export function PersonFacts({
  member,
  onShowOnMap,
}: {
  member: Member;
  onShowOnMap: ShowOnMap;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.view-mode" });
  const { t: tCommon } = useTranslation(undefined, { keyPrefix: "common" });
  const life = useMemberLife(member);
  const restrictions = useWorkspaceStore((s) => s.selectedTree?.restrictions);
  const evidence = (...fields: CitableField[]) =>
    !restrictions?.includes("sources") && (
      <FieldEvidence member={member} fields={fields} readOnly />
    );

  const fullName = [
    member.academicTitle,
    member.firstName,
    member.middleNames,
    member.lastName,
  ]
    .filter(Boolean)
    .join(" ");
  const otherNames = [
    member.maidenName &&
      tCommon("nee", {
        name: member.maidenName,
        context: birthNameContext(member.gender),
      }),
    member.baptismalName && t("baptised-as", { name: member.baptismalName }),
  ].filter(Boolean);

  return (
    <PanelSection title={t("facts")}>
      <dl className="divide-y rounded-xl border bg-card">
        <FactRow
          label={t("name")}
          detail={otherNames.join(" · ")}
          evidence={evidence(
            "first_name",
            "middle_names",
            "last_name",
            "maiden_name",
            "baptismal_name",
          )}
        >
          {fullName}
        </FactRow>
        {(member.date.birth || member.birthplace) && (
          <FactRow
            label={t("born")}
            detail={member.date.birth && member.birthplace}
            evidence={evidence("date_of_birth", "birthplace")}
            pin={
              member.birthplace && (
                <MapPinButton
                  location={member.birthplace}
                  onShowOnMap={onShowOnMap}
                />
              )
            }
          >
            {member.date.birth
              ? formatDate(member.date.birth)
              : member.birthplace}
          </FactRow>
        )}
        {isDeceased(member) && (
          <FactRow
            label={t("died")}
            detail={life.age}
            evidence={evidence("date_of_death")}
          >
            {member.date.death
              ? formatDate(member.date.death)
              : tCommon("date-unknown")}
          </FactRow>
        )}
        {member.cemetery && !restrictions?.includes("events") && (
          <FactRow
            label={t("buried")}
            pin={
              <MapPinButton
                location={member.cemetery}
                onShowOnMap={onShowOnMap}
              />
            }
          >
            {member.cemetery}
          </FactRow>
        )}
      </dl>
    </PanelSection>
  );
}

/** Where a person grew up and lived. */
export function PersonPlaces({
  member,
  onShowOnMap,
}: {
  member: Member;
  onShowOnMap: ShowOnMap;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.view-mode" });
  const { hometown } = member;
  const lived = member.placesLived.filter((place) => place.location);
  const places: PlaceLived[] = lived.some(
    (place) => place.location === hometown,
  )
    ? lived
    : hometown
      ? [{ location: hometown }, ...lived]
      : lived;
  if (places.length === 0) return null;

  const years = (from?: string | null, to?: string | null) =>
    from || to ? `${from || "?"}–${to || ""}` : "";

  return (
    <PanelSection title={t("places")}>
      <ul className="flex flex-col">
        {places.map((place, index) => (
          <li key={index} className="flex min-h-7 items-center gap-2 text-sm">
            <span className="w-20 shrink-0 text-[13px] text-muted-foreground tabular-nums">
              {years(place.from, place.to)}
            </span>
            <span className="min-w-0 break-words">{place.location}</span>
            {place.location === hometown && (
              <Badge variant="muted">{t("hometown")}</Badge>
            )}
            <span className="ml-auto flex">
              <MapPinButton
                location={place.location}
                onShowOnMap={onShowOnMap}
              />
            </span>
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}

export function PersonBiography({ member }: { member: Member }) {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.view-mode" });
  if (!member.additionalData) return null;
  return (
    <PanelSection title={t("biography")}>
      <ClampedText>
        <MarkdownContent content={member.additionalData} />
      </ClampedText>
    </PanelSection>
  );
}
