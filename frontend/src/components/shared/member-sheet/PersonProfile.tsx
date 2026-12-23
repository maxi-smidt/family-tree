import { useEffect, useRef, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { useCanEditEvidence } from "@/components/shared/evidence/useCanEditEvidence";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useMemberEvidence } from "@/hooks/useMemberEvidence";
import { useMemberTimeline } from "@/hooks/useMemberTimeline";
import { useIsMobile } from "@/hooks/useMobile";
import { useTaskStore } from "@/hooks/useTaskStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { cn } from "@/lib/utils";
import type { Member } from "@/types/member";
import type { ShareArea } from "@/types/workspace";
import { canEditArea } from "@/utils/accessLevels";
import type { MemberSheetTab } from "@/utils/memberSheetState";
import { IdentityLinksPanel } from "./IdentityLinksPanel";
import { MemberDiseases } from "./MemberDiseases";
import { MemberDocuments } from "./MemberDocuments";
import { MemberEvidenceGaps } from "./MemberEvidenceGaps";
import { MemberFamily } from "./MemberFamily";
import { MemberPhotos } from "./MemberPhotos";
import { MemberTasks } from "./MemberTasks";
import { MemberTimeline } from "./MemberTimeline";
import { PersonBiography, PersonFacts, PersonPlaces } from "./PersonFacts";
import { EvidenceMeter, PersonIdentity } from "./PersonHeader";

type Props = {
  member: Member;
  editing: boolean;
  /** Shown in place of every tab, e.g. while the details load. */
  placeholder?: ReactNode;
  /** Shown above every tab, e.g. when some details failed to load. */
  notice?: ReactNode;
  /** The form that takes the place of the facts while editing. */
  editor: ReactNode;
  photoSlotRef?: Ref<HTMLDivElement>;
  activeTab: MemberSheetTab;
  onTabChange: (tab: MemberSheetTab) => void;
  onOpenMember?: (memberId: string) => void;
  onShowLocationOnMap: (location: string) => void;
  /** On a phone: whether the name has scrolled out of view. */
  onNameHidden: (hidden: boolean) => void;
};

/**
 * Everything about one person, in the same four tabs whether they are being
 * read or edited. While reading, tabs without content are left out; adding
 * and changing things is only offered while editing.
 */
export const PersonProfile = ({
  member,
  editing,
  placeholder,
  notice,
  editor,
  photoSlotRef,
  activeTab,
  onTabChange,
  onOpenMember,
  onShowLocationOnMap,
  onNameHidden,
}: Props) => {
  const { t } = useTranslation(undefined, {
    keyPrefix: "sheet.member-sheet.tabs",
  });
  const isMobile = useIsMobile();
  const selectedTree = useWorkspaceStore((s) => s.selectedTree);
  const shows = (area: ShareArea) =>
    !selectedTree?.restrictions?.includes(area);
  const edits = (area: ShareArea) => editing && canEditArea(selectedTree, area);
  const canCite = useCanEditEvidence();
  // The map follows events, and the notes follow stories (#1101).
  const showOnMap = shows("events") ? onShowLocationOnMap : undefined;

  const { own: timeline } = useMemberTimeline(member);
  const { missing } = useMemberEvidence(member);
  const gaps = canCite ? missing : [];
  const isLinked = (item: { linkedMemberIds: string[] }) =>
    item.linkedMemberIds.includes(member.id);
  const photoCount = useGalleryStore(
    (s) => s.galleryImages.filter(isLinked).length,
  );
  const documentCount = useDocumentStore(
    (s) => s.documents.filter((d) => d.memberIds.includes(member.id)).length,
  );
  const tasks = useTaskStore((s) => s.tasks);
  const memberTasks = shows("tasks") ? tasks.filter(isLinked) : [];
  const showPhotos = shows("gallery") && (photoCount > 0 || edits("gallery"));
  const showDocuments =
    shows("sources") && (documentCount > 0 || edits("sources"));
  const showTasks = memberTasks.length > 0 || edits("tasks");

  const tabs: { id: MemberSheetTab; count: number; visible: boolean }[] = [
    { id: "overview", count: 0, visible: true },
    {
      id: "timeline",
      count: timeline.length,
      visible: timeline.length > 0 || edits("events") || edits("stories"),
    },
    {
      id: "media",
      count:
        (showPhotos ? photoCount : 0) + (showDocuments ? documentCount : 0),
      visible: showPhotos || showDocuments,
    },
    {
      id: "research",
      count: gaps.length + memberTasks.filter((task) => !task.done).length,
      visible: gaps.length > 0 || showTasks,
    },
  ];
  const visibleTabs = tabs.filter((tab) => tab.visible);
  const tab = visibleTabs.some((item) => item.id === activeTab)
    ? activeTab
    : "overview";

  // Someone else's panel starts at the top again.
  useEffect(() => () => onNameHidden(false), [onNameHidden]);

  // On a phone the tabs can be wider than the screen.
  useEffect(() => {
    listRef.current
      ?.querySelector("[data-state=active]")
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [tab]);

  // A new tab starts at its top; on a phone the header stays scrolled away.
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isMobile) {
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
      return;
    }
    const root = rootRef.current;
    // The tabs stick to the top, so what lies above them says where they start.
    const body = bodyRef.current;
    if (!root || !body) return;
    const start = body.offsetTop - (listRef.current?.offsetHeight ?? 0);
    if (root.scrollTop > start) root.scrollTop = start;
  }, [tab, isMobile]);

  const content = "flex flex-col gap-6 data-[state=inactive]:hidden";

  return (
    <Tabs
      ref={rootRef}
      value={tab}
      onValueChange={(value) => onTabChange(value as MemberSheetTab)}
      className={cn(
        "relative min-h-0 flex-1 gap-0",
        isMobile ? "block overflow-y-auto" : "overflow-hidden",
      )}
      onScroll={
        isMobile
          ? (event) => {
              if (event.target === event.currentTarget)
                onNameHidden(event.currentTarget.scrollTop > 56);
            }
          : undefined
      }
    >
      <PersonIdentity
        member={member}
        editing={editing}
        photoSlotRef={photoSlotRef}
      />
      <EvidenceMeter
        member={member}
        onShowGaps={() => onTabChange("research")}
      />
      {visibleTabs.length > 1 && (
        <TabsList
          ref={listRef}
          variant="line"
          className="sticky top-0 z-10 w-full shrink-0 justify-start overflow-x-auto border-b bg-background px-4 [scrollbar-width:none] group-data-[orientation=horizontal]/tabs:h-10"
        >
          {visibleTabs.map(({ id, count }) => (
            <TabsTrigger
              key={id}
              value={id}
              className="flex-none px-2 text-[13px] group-data-[orientation=horizontal]/tabs:after:bottom-[-4px]"
            >
              {t(id)}
              {count > 0 && (
                <span className="rounded-full bg-muted px-1.5 text-[11px] font-semibold tabular-nums">
                  {count}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      )}
      <div
        ref={bodyRef}
        className={cn(
          "px-5 pt-4 pb-6",
          !isMobile && "min-h-0 flex-1 overflow-y-auto",
        )}
      >
        {notice}
        {placeholder ?? (
          <>
            {/* The form stays mounted behind the other tabs, so it keeps what
                was typed but could not be saved yet. */}
            <TabsContent
              value="overview"
              forceMount
              hidden={tab !== "overview"}
              className={content}
            >
              {editing ? (
                editor
              ) : (
                <>
                  <PersonFacts member={member} onShowOnMap={showOnMap} />
                  <MemberFamily
                    member={member}
                    onOpenMember={onOpenMember}
                    layout={isMobile ? "rows" : "chips"}
                  />
                  {shows("events") && (
                    <PersonPlaces member={member} onShowOnMap={showOnMap} />
                  )}
                  {shows("stories") && <PersonBiography member={member} />}
                </>
              )}
              {shows("diseases") &&
                (!!member.diseases?.length || edits("diseases")) && (
                  <MemberDiseases
                    key={member.id}
                    member={member}
                    canEdit={edits("diseases")}
                  />
                )}
              <IdentityLinksPanel member={member} editing={editing} />
            </TabsContent>
            <TabsContent value="timeline" className={content}>
              <MemberTimeline
                member={member}
                editing={editing}
                onShowLocationOnMap={showOnMap}
              />
            </TabsContent>
            <TabsContent value="media" className={content}>
              {showPhotos && (
                <MemberPhotos member={member} canAdd={edits("gallery")} />
              )}
              {showDocuments && (
                <MemberDocuments member={member} canEdit={edits("sources")} />
              )}
            </TabsContent>
            <TabsContent value="research" className={content}>
              <MemberEvidenceGaps
                member={member}
                missing={gaps}
                canCite={editing}
                canAddTask={edits("tasks")}
              />
              {showTasks && (
                <MemberTasks member={member} canEdit={edits("tasks")} />
              )}
            </TabsContent>
          </>
        )}
      </div>
    </Tabs>
  );
};
