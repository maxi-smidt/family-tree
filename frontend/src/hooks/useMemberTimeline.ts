import {
  vitalEventsOf,
  type TimelineItem,
} from "@/components/shared/timeline/timelineItems";
import { useEventStore } from "@/hooks/useEventStore";
import { useMemberFamily } from "@/hooks/useMemberFamily";
import { useStoryStore } from "@/hooks/useStoryStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import type { Member } from "@/types/member";
import { getYear } from "@/utils/dateUtils";

const vitalItems = (
  ...args: Parameters<typeof vitalEventsOf>
): TimelineItem[] =>
  vitalEventsOf(...args).map((data) => ({ kind: "vital", data }));

/**
 * A person's life: `own` holds their birth, death, events and stories,
 * `family` the births and deaths of close relatives while they were alive.
 */
export function useMemberTimeline(member: Member): {
  own: TimelineItem[];
  family: TimelineItem[];
} {
  const allEvents = useEventStore((s) => s.events);
  const allStories = useStoryStore((s) => s.stories);
  const restrictions = useWorkspaceStore((s) => s.selectedTree?.restrictions);
  const groups = useMemberFamily(member);

  const isLinked = (item: { linkedMemberIds: string[] }) =>
    item.linkedMemberIds.includes(member.id);
  const events = restrictions?.includes("events")
    ? []
    : allEvents.filter(isLinked);
  const stories = restrictions?.includes("stories")
    ? []
    : allStories.filter(isLinked);

  const from = getYear(member.date.birth);
  const to = getYear(member.date.death);
  const relatives = groups.flatMap((g) => g.people.map((p) => p.member));

  return {
    own: [
      ...vitalItems([member], events),
      ...events.map((data): TimelineItem => ({ kind: "event", data })),
      ...stories.map((data): TimelineItem => ({ kind: "story", data })),
    ],
    family: vitalItems(relatives, events).filter(({ data }) => {
      const year = getYear(data.date);
      return (
        year !== null &&
        (from === null || year >= from) &&
        (to === null || year <= to)
      );
    }),
  };
}
