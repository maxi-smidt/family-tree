import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { getYear } from "@/utils/dateUtils";
import type { VitalEvent } from "./timelineItems";

/** A birth or death on the timeline: who, then where and at what age. */
export function VitalEntry({
  vital,
  title,
}: {
  vital: VitalEvent;
  title: ReactNode;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "timeline-view.view" });
  const { member, type } = vital;
  const birthYear = getYear(member.date.birth);
  const deathYear = getYear(member.date.death);
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-semibold">{title}</p>
      <p className="truncate text-[12.5px] text-muted-foreground">
        {[
          t(type),
          type === "birth" ? member.birthplace : member.cemetery,
          type === "death" && birthYear !== null && deathYear !== null
            ? t("aged", { count: deathYear - birthYear })
            : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>
  );
}
