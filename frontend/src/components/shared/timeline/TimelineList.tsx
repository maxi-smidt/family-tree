import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { formatDate } from "@/utils/dateUtils";
import {
  TIMELINE_DOT,
  timelineItemType,
  type TimelineGroup,
  type TimelineItem,
} from "./timelineItems";

interface TimelineListProps {
  groups: TimelineGroup[];
  renderEntry: (item: TimelineItem) => ReactNode;
  /** Narrower columns and headings, for the person panel. */
  compact?: boolean;
  groupRef?: (key: string, element: HTMLElement | null) => void;
}

/**
 * Entries along a rail, under a heading per decade: the date on the left, a
 * dot coloured by entry type, then whatever `renderEntry` draws. Shared by the
 * Timeline page and the person panel.
 */
export function TimelineList({
  groups,
  renderEntry,
  compact = false,
  groupRef,
}: TimelineListProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "timeline-view.view" });
  const Heading = compact ? "h4" : "h2";

  return groups.map((group) => {
    const label =
      group.key === "undated" ? t("undated") : t("decade", { year: group.key });
    return (
      <section
        key={group.key}
        ref={groupRef && ((element) => groupRef(group.key, element))}
        aria-label={label}
        className={cn("scroll-mt-2", compact ? "mb-4" : "mb-6")}
      >
        <Heading
          className={cn(
            "mb-2 flex items-baseline gap-2 max-sm:pl-0",
            compact ? "pl-[7.25rem]" : "pl-[calc(6.5rem+2rem)]",
          )}
        >
          <span
            className={cn(
              "font-bold tracking-tight",
              compact ? "text-base" : "text-xl",
            )}
          >
            {label}
          </span>
          <span className="text-xs font-semibold text-muted-foreground">
            {t("entries", { count: group.items.length })}
          </span>
        </Heading>
        <ol>
          {group.items.map((item) => (
            <li
              key={item.data.id}
              className={cn(
                "group/timeline grid items-start gap-x-1 py-1.5 max-sm:grid-cols-1",
                compact
                  ? "grid-cols-[5.25rem_1.5rem_minmax(0,1fr)]"
                  : "grid-cols-[6.5rem_1.5rem_minmax(0,1fr)]",
              )}
            >
              <span className="pt-1 text-right text-[12.5px] text-muted-foreground tabular-nums max-sm:text-left">
                {item.data.date
                  ? formatDate(item.data.date) || item.data.date
                  : item.kind === "story"
                    ? t("story-date-unknown")
                    : "—"}
              </span>
              <span
                aria-hidden="true"
                className="relative flex self-stretch justify-center pt-2 max-sm:hidden"
              >
                <span
                  data-slot="timeline-connector"
                  className="absolute -inset-y-1.5 left-1/2 w-px -translate-x-1/2 bg-border group-first/timeline:top-[0.8125rem] group-last/timeline:bottom-[calc(100%-0.8125rem)]"
                />
                <span
                  data-slot="timeline-dot"
                  className={cn(
                    "relative size-2.5 shrink-0 rounded-full ring-4 ring-background",
                    TIMELINE_DOT[timelineItemType(item)],
                  )}
                />
              </span>
              <div className="min-w-0">{renderEntry(item)}</div>
            </li>
          ))}
        </ol>
      </section>
    );
  });
}
