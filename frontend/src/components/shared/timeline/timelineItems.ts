import type { Event } from "@/types/event";
import type { Member } from "@/types/member";
import type { Story } from "@/types/story";
import { comparePartialDates, getYear } from "@/utils/dateUtils";

/** A birth or death taken from a person's own dates. */
export interface VitalEvent {
  id: string;
  member: Member;
  type: "birth" | "death";
  date: string;
}

export type TimelineItem =
  | { kind: "event"; data: Event }
  | { kind: "story"; data: Story }
  | { kind: "vital"; data: VitalEvent };

export type TimelineItemType = "birth" | "death" | "event" | "story";

/** Rail-dot colour per entry type; matches the filter chips. */
export const TIMELINE_DOT: Record<TimelineItemType, string> = {
  birth: "bg-chart-birth",
  death: "bg-muted-foreground",
  event: "bg-warning",
  story: "bg-gender-f",
};

export const timelineItemType = (item: TimelineItem): TimelineItemType =>
  item.kind === "vital" ? item.data.type : item.kind;

/** Births and deaths that aren't already recorded as events. */
export function vitalEventsOf(
  members: Member[],
  events: Event[],
): VitalEvent[] {
  const recorded = new Set<string>();
  for (const event of events) {
    if (event.eventType !== "birth" && event.eventType !== "death") continue;
    for (const id of event.linkedMemberIds) {
      recorded.add(`${event.eventType}-${id}`);
    }
  }
  return members.flatMap((member) =>
    (["birth", "death"] as const).flatMap((type) => {
      const id = `${type}-${member.id}`;
      const date = member.date[type];
      return date && !recorded.has(id) ? [{ id, member, type, date }] : [];
    }),
  );
}

/** Undated entries always sink to the end, whatever the direction. */
export function sortTimelineItems(
  items: TimelineItem[],
  order: "newest" | "oldest",
): TimelineItem[] {
  const dir = order === "oldest" ? 1 : -1;
  return [...items].sort((a, b) => {
    if (!a.data.date !== !b.data.date) return a.data.date ? -1 : 1;
    return dir * comparePartialDates(a.data.date, b.data.date);
  });
}

export interface TimelineGroup {
  /** The decade's first year, or "undated". */
  key: string;
  items: TimelineItem[];
}

/** Consecutive entries of a sorted list, grouped by decade. */
export function groupByDecade(items: TimelineItem[]): TimelineGroup[] {
  const groups: TimelineGroup[] = [];
  for (const item of items) {
    const year = getYear(item.data.date);
    const key = year === null ? "undated" : String(Math.floor(year / 10) * 10);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, items: [item] });
  }
  return groups;
}
