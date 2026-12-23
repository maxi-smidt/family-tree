import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { ContentCard } from "@/components/shared/content/ContentCard";
import { ConfirmDeleteDialog } from "@/components/shared/dialog/ConfirmDeleteDialog";
import { memberFullName } from "@/components/shared/MemberChip";
import { PersonName } from "@/components/shared/PersonName";
import {
  groupByDecade,
  sortTimelineItems,
  TIMELINE_DOT,
  type TimelineItem,
} from "@/components/shared/timeline/timelineItems";
import { TimelineList } from "@/components/shared/timeline/TimelineList";
import { VitalEntry } from "@/components/shared/timeline/VitalEntry";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { EventDialog } from "@/components/view/timeline-view/EventDialog";
import { useContentManager } from "@/hooks/useContentManager";
import { useEventStore } from "@/hooks/useEventStore";
import { useMemberFamily } from "@/hooks/useMemberFamily";
import { useMemberTimeline } from "@/hooks/useMemberTimeline";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useStoryStore } from "@/hooks/useStoryStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { cn } from "@/lib/utils";
import type { Event } from "@/types/event";
import { getEventTypeInfo, getEventTypeLabel } from "@/types/eventTypes";
import type { Member } from "@/types/member";
import type { Story } from "@/types/story";
import { canEditArea } from "@/utils/accessLevels";
import { ClampedText } from "./ClampedText";
import { LinkedDocumentList } from "./LinkedDocumentList";
import { PanelSection } from "./PanelSection";
import { StoryDialog } from "./StoryDialog";

type Filter = "all" | "event" | "story";

type Props = {
  member: Member;
  /** Offer adding, editing and deleting where the viewer may. */
  editing: boolean;
  onShowLocationOnMap?: (location: string) => void;
};

/**
 * A person's life in order, built from the parts of the Timeline page.
 * Relatives' births and deaths during it can be switched on.
 */
export const MemberTimeline = ({
  member,
  editing,
  onShowLocationOnMap,
}: Props) => {
  const { t, i18n } = useTranslation(undefined, {
    keyPrefix: "timeline-view.view",
  });
  const { t: tPanel } = useTranslation(undefined, {
    keyPrefix: "sheet.timeline",
  });
  const members = useMemberStore((s) => s.members);
  const removeEvent = useEventStore((s) => s.removeEvent);
  const removeStory = useStoryStore((s) => s.removeStory);
  const selectedTree = useWorkspaceStore((s) => s.selectedTree);
  const canEditEvents = editing && canEditArea(selectedTree, "events");
  const canEditStories = editing && canEditArea(selectedTree, "stories");
  const [filter, setFilter] = useState<Filter>("all");
  const [showFamily, setShowFamily] = useState(false);

  const { own: items, family: familyItems } = useMemberTimeline(member);
  const relations = new Map(
    useMemberFamily(member).flatMap((group) =>
      group.people.map((person) => [person.member.id, person.relation]),
    ),
  );
  const events = useContentManager<Event>(removeEvent);
  const stories = useContentManager<Story>(removeStory);

  const countOf = (kind: Filter) =>
    kind === "all"
      ? items.length
      : items.filter((item) => item.kind === kind).length;
  const filters = (["all", "event", "story"] as const).filter(
    (key) => key === "all" || countOf(key) > 0,
  );
  const shown = sortTimelineItems(
    [
      ...items.filter((item) => filter === "all" || item.kind === filter),
      ...(showFamily ? familyItems : []),
    ],
    "oldest",
  );

  const others = (memberIds: string[]) => {
    const linked = memberIds
      .filter((id) => id !== member.id)
      .map((id) => members.find((m) => m.id === id))
      .filter((m): m is Member => !!m);
    if (linked.length === 0) return undefined;
    return (
      <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">
        ·{" "}
        {linked.map((person, index) => (
          <Fragment key={person.id}>
            {index > 0 && ", "}
            <PersonName memberId={person.id} name={memberFullName(person)} />
          </Fragment>
        ))}
      </span>
    );
  };

  const actions = (
    kind: "event" | "story",
    onEdit: () => void,
    onDelete: () => void,
  ) => (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t(`edit-${kind}`)}
        onClick={onEdit}
      >
        <Pencil aria-hidden="true" className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t(`delete-${kind}`)}
        onClick={onDelete}
      >
        <Trash2 aria-hidden="true" className="size-3.5" />
      </Button>
    </>
  );

  const renderEntry = (item: TimelineItem) => {
    if (item.kind === "vital") {
      const { member: person, type } = item.data;
      const name = memberFullName(person);
      const relation = relations.get(person.id);
      return (
        <div className="py-1">
          <VitalEntry
            vital={item.data}
            title={
              person.id === member.id ? (
                t(type === "birth" ? "vital-born" : "vital-died", { name })
              ) : (
                <PersonName memberId={person.id} name={name}>
                  {tPanel(type === "birth" ? "family-born" : "family-died", {
                    relation,
                    name: person.firstName || name,
                  })}
                </PersonName>
              )
            }
          />
        </div>
      );
    }
    const isEvent = item.kind === "event";
    const text = isEvent ? item.data.description : item.data.content;
    return (
      <ContentCard
        icon={isEvent ? getEventTypeInfo(item.data.eventType).icon : BookOpen}
        title={
          isEvent
            ? getEventTypeLabel(item.data.eventType, i18n.t)
            : item.data.title
        }
        metadata={others(item.data.linkedMemberIds)}
        location={isEvent ? item.data.location : undefined}
        onShowLocationOnMap={
          isEvent && item.data.location && onShowLocationOnMap
            ? () => onShowLocationOnMap(item.data.location!)
            : undefined
        }
        className="rounded-xl px-3 py-2.5 shadow-xs hover:bg-card"
        actions={
          item.kind === "event"
            ? canEditEvents &&
              actions(
                "event",
                () => events.handleEdit(item.data),
                () => events.openDeleteDialog(item.data),
              )
            : canEditStories &&
              actions(
                "story",
                () => stories.handleEdit(item.data),
                () => stories.openDeleteDialog(item.data),
              )
        }
      >
        {text && (
          <ClampedText className="mt-1 whitespace-pre-wrap">{text}</ClampedText>
        )}
        <LinkedDocumentList documentIds={item.data.documentIds} />
      </ContentCard>
    );
  };

  return (
    <>
      <PanelSection
        title={tPanel("title")}
        actions={
          (canEditEvents || canEditStories) && (
            <>
              {canEditEvents && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={events.handleAdd}
                >
                  <Plus />
                  {t("add-event")}
                </Button>
              )}
              {canEditStories && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={stories.handleAdd}
                >
                  <Plus />
                  {tPanel("add-story")}
                </Button>
              )}
            </>
          )
        }
      >
        {(filters.length > 1 || familyItems.length > 0) && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {filters.length > 1 && (
              <ToggleGroup
                type="single"
                variant="chip"
                size="sm"
                spacing={2}
                value={filter}
                onValueChange={(value) => value && setFilter(value as Filter)}
                aria-label={t("type-filter")}
                className="flex-wrap"
              >
                {filters.map((key) => (
                  <ToggleGroupItem key={key} value={key}>
                    {key !== "all" && (
                      <span
                        aria-hidden="true"
                        className={cn("size-2 rounded-full", TIMELINE_DOT[key])}
                      />
                    )}
                    {t(`chip.${key}`)}
                    <span className="tabular-nums opacity-60">
                      {countOf(key)}
                    </span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
            {familyItems.length > 0 && (
              <Toggle
                variant="chip"
                size="sm"
                pressed={showFamily}
                onPressedChange={setShowFamily}
                title={tPanel("family-hint")}
                className="px-3"
              >
                {tPanel("family")}
                <span className="tabular-nums opacity-60">
                  {familyItems.length}
                </span>
              </Toggle>
            )}
          </div>
        )}
        {shown.length > 0 ? (
          <TimelineList
            groups={groupByDecade(shown)}
            renderEntry={renderEntry}
            compact
          />
        ) : (
          <p className="text-sm text-muted-foreground">{tPanel("empty")}</p>
        )}
      </PanelSection>

      <EventDialog
        open={events.isDialogOpen}
        onOpenChange={events.setIsDialogOpen}
        event={events.editingItem}
        initialMemberId={member.id}
      />
      <StoryDialog
        open={stories.isDialogOpen}
        onOpenChange={stories.setIsDialogOpen}
        story={stories.editingItem}
        initialMemberId={member.id}
      />
      <ConfirmDeleteDialog
        open={!!events.itemToDelete}
        onOpenChange={events.closeDeleteDialog}
        onConfirm={() => void events.handleDelete()}
        title={t("delete-dialog.title")}
        description={t("delete-dialog.description")}
        cancelText={t("delete-dialog.cancel")}
        confirmText={t("delete-dialog.delete")}
      />
      <ConfirmDeleteDialog
        open={!!stories.itemToDelete}
        onOpenChange={stories.closeDeleteDialog}
        onConfirm={() => void stories.handleDelete()}
        title={t("delete-story-dialog.title")}
        description={t("delete-story-dialog.description")}
        cancelText={t("delete-story-dialog.cancel")}
        confirmText={t("delete-story-dialog.delete")}
      />
    </>
  );
};
