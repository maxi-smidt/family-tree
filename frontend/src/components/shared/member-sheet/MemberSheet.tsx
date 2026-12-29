import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Member } from "@/types/member";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { PersonToolbar } from "./PersonHeader";
import { PersonProfile } from "./PersonProfile";
import { ADD_ANOTHER, EditMode, SaveStatus, SUBMIT_INTENT } from "./EditMode";
import { RelativeFields } from "./RelativeFields";
import { Button } from "@/components/ui/button";
import { ChevronLeft, CircleAlert, X } from "lucide-react";
import { useIsMobile } from "@/hooks/useMobile";
import { useTranslation } from "react-i18next";
import { ConfirmDeleteDialog } from "@/components/shared/dialog/ConfirmDeleteDialog";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useMemberDetail } from "@/hooks/useMemberDetail";
import { useEventStore } from "@/hooks/useEventStore";
import { useStoryStore } from "@/hooks/useStoryStore";
import { useTaskStore } from "@/hooks/useTaskStore";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useAuthStore } from "@/hooks/useAuthStore";
import {
  combineLoads,
  useDeferredStoreLoad,
} from "@/hooks/useDeferredStoreLoad";
import { useNavigationStore } from "@/hooks/useNavigationStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { UnsavedChangesDialog } from "@/components/shared/dialog/UnsavedChangesDialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  MemberSheetMode,
  MemberSheetState,
  MemberSheetTab,
} from "@/utils/memberSheetState";
import { getMemberFullName } from "@/utils/memberUtils";
import type { NewRelative } from "@/utils/relatives";
import { toast } from "sonner";

type Props = {
  isOpen: boolean;
  onClose?: () => void;
  member: Member | null;
  canEdit?: boolean;
  isNewMember?: boolean;
  onSaveNewMember?: (
    data: Member,
    options: { addAnother: boolean },
  ) => Promise<void> | void;
  /** Whom a new person is related to, and how. */
  relative?: NewRelative | null;
  onRelativeChange?: (relative: NewRelative) => void;
  /** Make someone already in the tree the relative instead. */
  onConnectExisting?: (memberId: string) => Promise<void>;
  canAddAnother?: boolean;
  /** Switch the panel to another member (family chips in view mode). */
  onOpenMember?: (memberId: string) => void;
  /** Leave the current page for this person's place in the tree. */
  onShowInTree?: () => void;
  onShowBranch?: () => void;
};

/**
 * The panel for one person. For someone in the tree, the sheet store (and so
 * the URL) holds the tab and whether they are being edited. A new person only
 * exists in this form, so it leaves the store alone.
 */
export const MemberSheet = ({
  isOpen,
  onClose,
  member,
  canEdit = true,
  isNewMember = false,
  onSaveNewMember,
  relative = null,
  onRelativeChange,
  onConnectExisting,
  canAddAnother = true,
  onOpenMember,
  onShowInTree,
  onShowBranch,
}: Props) => {
  const { t } = useTranslation(undefined, {
    keyPrefix: "sheet.member-sheet",
  });
  const { t: tRelative } = useTranslation(undefined, {
    keyPrefix: "sheet.new-relative",
  });
  const { removeMember } = useMemberStore();
  const { refreshEvents, initialized: eventsInitialized } = useEventStore();
  const { refreshStories, initialized: storiesInitialized } = useStoryStore();
  const { refreshTasks, initialized: tasksInitialized } = useTaskStore();
  const restrictions = useWorkspaceStore((s) => s.selectedTree?.restrictions);
  const { refreshDocuments, initialized: documentsInitialized } =
    useDocumentStore();
  const { refreshGalleryImages, initialized: galleryInitialized } =
    useGalleryStore();
  const setMapFocus = useNavigationStore((s) => s.setMapFocus);
  const navigateTo = useNavigationStore((s) => s.navigateTo);
  const workspaceId = useWorkspaceStore((s) => s.selectedTree?.id);
  const savedSheetState = useMemberSheetStore((s) =>
    workspaceId ? s.openSheets[workspaceId] : undefined,
  );
  const setOpenSheet = useMemberSheetStore((s) => s.setOpenSheet);
  const clearOpenSheet = useMemberSheetStore((s) => s.clearOpenSheet);
  const editFormId = useId();
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isUnsavedDialogOpen, setIsUnsavedDialogOpen] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [existingId, setExistingId] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const anchor = useMemberStore((s) =>
    s.members.find((m) => m.id === relative?.anchorId),
  );
  const existing = useMemberStore((s) =>
    s.members.find((m) => m.id === existingId),
  );
  // Where the header leaves room for the portrait the form can change.
  const [photoSlot, setPhotoSlot] = useState<HTMLDivElement | null>(null);
  const [nameHidden, setNameHidden] = useState(false);
  const flushAutosaveRef = useRef<() => Promise<void>>(async () => {});
  const sheetState =
    !isNewMember && savedSheetState?.memberId === member?.id
      ? savedSheetState
      : undefined;
  // A new person only exists in this form until "Create", so there is no view
  // mode to switch to: leaving the form would throw the typed input away.
  const isViewingEditMode =
    isNewMember || (canEdit && sheetState?.mode === "edit");
  // A new person's form has no tabs.
  const activeTab: MemberSheetTab = sheetState?.tab ?? "overview";
  const isMobile = useIsMobile();

  // Each new person starts with an empty form.
  useEffect(() => setExistingId(null), [member?.id]);

  // Fetch full member detail when the sheet opens for an existing member. The
  // spinner is skipped when it is already up to date.
  const detail = useMemberDetail(
    member?.id,
    isOpen && !!member && !isNewMember,
  );

  const focusFirstName = useCallback(
    () =>
      requestAnimationFrame(() =>
        document.getElementById(`${editFormId}-firstName`)?.focus(),
      ),
    [editFormId],
  );
  // Opened for editing while the form was still loading.
  const [focusFormWhenLoaded, setFocusFormWhenLoaded] = useState(false);
  useEffect(() => {
    if (detail.status === "loading" || !focusFormWhenLoaded) return;
    setFocusFormWhenLoaded(false);
    focusFirstName();
  }, [detail.status, focusFormWhenLoaded, focusFirstName]);
  // What had the focus before, usually the person that was clicked.
  const openedFromRef = useRef<Element | null>(null);

  // Defer secondary-domain stores until the sheet opens for an existing member.
  // Passing `|| skipLoads` makes the shared hook a no-op while the
  // sheet is closed or showing an unsaved new member.
  const skipLoads = !isOpen || isNewMember;
  const recordsLoad = combineLoads(
    useDeferredStoreLoad(
      eventsInitialized || skipLoads,
      refreshEvents,
      "events",
    ),
    useDeferredStoreLoad(
      storiesInitialized || skipLoads,
      refreshStories,
      "stories",
    ),
    useDeferredStoreLoad(tasksInitialized || skipLoads, refreshTasks, "tasks"),
    useDeferredStoreLoad(
      documentsInitialized || skipLoads,
      refreshDocuments,
      "sources",
    ),
    useDeferredStoreLoad(
      galleryInitialized || skipLoads,
      refreshGalleryImages,
      "gallery",
    ),
  );
  // Visitors of a public link only get the people, so these always fail there.
  const isSignedIn = useAuthStore((s) => s.status === "authenticated");
  const recordsFailed = recordsLoad.failed && isSignedIn;

  if (!member) return null;

  const updateSheet = (
    changes: Partial<Pick<MemberSheetState, "tab" | "mode">>,
  ) => {
    if (isNewMember || !workspaceId) return;
    setOpenSheet(workspaceId, {
      memberId: member.id,
      tab: activeTab,
      mode: isViewingEditMode ? "edit" : "view",
      ...changes,
    });
  };
  const handleTabChange = (tab: MemberSheetTab) => updateSheet({ tab });

  const closeSheet = async () => {
    if (!isNewMember) await flushAutosaveRef.current();
    if (!isNewMember && workspaceId) clearOpenSheet(workspaceId);
    onClose?.();
  };

  const handleDelete = async () => {
    await flushAutosaveRef.current();
    await removeMember(member.id);
    setIsDeleteDialogOpen(false);
    await closeSheet();
  };

  const handleCloseRequest = async () => {
    // Existing members autosave (and flush on EditMode unmount), so there's
    // never an unsaved change to warn about there — only new members, which
    // are purely client-side until an explicit "Save", need the
    // discard/save/stay prompt.
    if (isNewMember && isDirty) {
      setIsUnsavedDialogOpen(true);
      return;
    }
    await closeSheet();
  };

  const handleDiscard = async () => {
    setIsUnsavedDialogOpen(false);
    await closeSheet();
  };

  const handleConnectExisting = async () => {
    if (!existingId || !onConnectExisting) return;
    setIsConnecting(true);
    try {
      await onConnectExisting(existingId);
      await closeSheet();
    } catch {
      toast.error(tRelative("connect-error"));
    } finally {
      setIsConnecting(false);
    }
  };

  const handleSaveAndClose = () => {
    const form = document.getElementById(editFormId) as HTMLFormElement | null;
    form?.requestSubmit();
    setIsUnsavedDialogOpen(false);
  };

  // Cross-view "show on map" (#554): jump from a location field in the view
  // mode straight to the Map view, focused on that location.
  const handleShowLocationOnMap = async (location: string) => {
    const memberId = member.id;
    await closeSheet();
    setMapFocus({ location, memberId });
    navigateTo("map-view");
  };

  const handleShowInTree = async () => {
    await flushAutosaveRef.current();
    onShowInTree?.();
  };

  const handleShowBranch = async () => {
    await flushAutosaveRef.current();
    onShowBranch?.();
  };

  const handleModeChange = async (mode: MemberSheetMode) => {
    if (isViewingEditMode) await flushAutosaveRef.current();
    updateSheet({ mode });
  };

  const anchorName = anchor ? getMemberFullName(anchor) : "";
  // The map follows events (#1101).
  const mapLocation = restrictions?.includes("events")
    ? null
    : member.birthplace ||
      member.hometown ||
      member.placesLived.find((place) => place.location)?.location ||
      member.cemetery;

  const editor = (
    <EditMode
      key={`${workspaceId ?? "no-tree"}:${member.id}`}
      member={member}
      formId={editFormId}
      isNew={isNewMember}
      onSaved={async (data, options) => {
        if (isNewMember && onSaveNewMember) {
          await onSaveNewMember(data, options);
        }
        if (options.addAnother) {
          toast.success(tRelative("added", { name: getMemberFullName(data) }));
        } else {
          await closeSheet();
        }
      }}
      onDirtyChange={setIsDirty}
      onSaveStatusChange={setSaveStatus}
      onAutosaveFlush={(flush) => {
        flushAutosaveRef.current = flush;
      }}
      photoSlot={photoSlot}
      onOpenMember={onOpenMember}
      detailReady={detail.status === "ready"}
    />
  );

  return (
    <Sheet
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) void handleCloseRequest();
      }}
    >
      <SheetContent
        data-new-person={isNewMember ? "" : undefined}
        className={cn(
          "w-full max-w-full gap-0 sm:max-w-none",
          // Up to 45% of the window, but never narrower than it always was.
          isNewMember ? "sm:w-[30rem]" : "sm:w-[clamp(30rem,45vw,42rem)]",
        )}
        showCloseButton={false}
        overlayClassName="bg-foreground/5"
        onOpenAutoFocus={(e) => {
          openedFromRef.current = document.activeElement;
          if (!isViewingEditMode || (isMobile && !isNewMember)) return;
          if (detail.status === "loading") {
            setFocusFormWhenLoaded(true);
            return;
          }
          e.preventDefault();
          focusFirstName();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const openedFrom = openedFromRef.current;
          if (openedFrom instanceof HTMLElement) openedFrom.focus();
        }}
      >
        {isNewMember ? (
          <>
            <SheetHeader
              className={cn(
                "flex-row items-center",
                isMobile ? "gap-1 px-1 py-1" : "gap-2 border-b px-5 py-3",
              )}
            >
              {isMobile && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  aria-label={t("back")}
                  onClick={() => void handleCloseRequest()}
                >
                  <ChevronLeft className="size-5" />
                </Button>
              )}
              <div className={cn("min-w-0 flex-1", isMobile && "text-center")}>
                <SheetTitle
                  className={cn(
                    "truncate font-semibold",
                    isMobile ? "text-[15px]" : "text-sm text-muted-foreground",
                  )}
                >
                  {relative
                    ? tRelative(`title.${relative.kind}`, { name: anchorName })
                    : tRelative("title.person")}
                </SheetTitle>
                <SheetDescription className="sr-only">
                  {tRelative("description")}
                </SheetDescription>
              </div>
              {isMobile ? (
                <span className="size-11" aria-hidden="true" />
              ) : (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("close")}
                  onClick={() => void handleCloseRequest()}
                >
                  <X />
                </Button>
              )}
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              {relative && onRelativeChange && (
                <RelativeFields
                  relative={relative}
                  onRelativeChange={onRelativeChange}
                  existingId={existingId}
                  onExistingChange={setExistingId}
                />
              )}
              {relative && existing && (
                <p className="mt-4 text-sm text-muted-foreground">
                  {tRelative(`connect-hint.${relative.kind}`, {
                    person: getMemberFullName(existing),
                    name: anchorName,
                  })}
                </p>
              )}
              {/* Kept while someone else is picked, so clearing the pick
                  brings back what was typed. */}
              <div hidden={!!existing}>{editor}</div>
            </div>
          </>
        ) : (
          <>
            <PersonToolbar
              member={member}
              editing={isViewingEditMode}
              canEdit={canEdit}
              saveStatus={saveStatus}
              showName={nameHidden}
              onModeChange={(mode) => void handleModeChange(mode)}
              onShowInTree={onShowInTree && (() => void handleShowInTree())}
              onShowBranch={onShowBranch && (() => void handleShowBranch())}
              onShowOnMap={
                mapLocation
                  ? () => void handleShowLocationOnMap(mapLocation)
                  : undefined
              }
              onDelete={() => setIsDeleteDialogOpen(true)}
              onClose={() => void handleCloseRequest()}
            />
            <PersonProfile
              key={member.id}
              member={member}
              editing={isViewingEditMode}
              editor={editor}
              photoSlotRef={
                isViewingEditMode && detail.status !== "loading"
                  ? setPhotoSlot
                  : undefined
              }
              activeTab={activeTab}
              onTabChange={handleTabChange}
              onOpenMember={onOpenMember}
              onShowLocationOnMap={(location) =>
                void handleShowLocationOnMap(location)
              }
              onNameHidden={setNameHidden}
              notice={
                (detail.status === "failed" || recordsFailed) && (
                  <div
                    role="alert"
                    className="mb-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                  >
                    <CircleAlert className="size-4 shrink-0 text-destructive" />
                    <span className="min-w-0 flex-1">{t("detail-error")}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={detail.retrying}
                      onClick={() => {
                        if (detail.status === "failed") void detail.retry();
                        recordsLoad.retry();
                      }}
                    >
                      {t("detail-retry")}
                    </Button>
                  </div>
                )
              }
              placeholder={
                detail.status === "loading" ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
                    <Spinner className="size-5" />
                    <span className="text-sm">{t("loading-detail")}</span>
                  </div>
                ) : undefined
              }
            />
          </>
        )}

        {isNewMember && (
          <SheetFooter className="mt-auto gap-2 border-t bg-background p-4">
            <div className="flex flex-wrap justify-end gap-2">
              {/* On a phone the back button in the header cancels. */}
              {!isMobile && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mr-auto"
                  onClick={() => void handleCloseRequest()}
                >
                  {tRelative("cancel")}
                </Button>
              )}
              {existing ? (
                <Button
                  type="button"
                  size="sm"
                  shortcut="save"
                  disabled={isConnecting}
                  onClick={() => void handleConnectExisting()}
                >
                  {tRelative("connect")}
                </Button>
              ) : (
                <>
                  {/* First in the DOM, so Enter in a field saves. */}
                  <Button
                    type="submit"
                    form={editFormId}
                    shortcut="save"
                    disabled={saveStatus === "saving"}
                    size="sm"
                    className="order-last"
                  >
                    {tRelative("save")}
                  </Button>
                  {canAddAnother && (
                    <Button
                      type="submit"
                      form={editFormId}
                      name={SUBMIT_INTENT}
                      value={ADD_ANOTHER}
                      variant="outline"
                      size="sm"
                      disabled={saveStatus === "saving"}
                    >
                      {tRelative("save-and-add-another")}
                    </Button>
                  )}
                </>
              )}
            </div>
          </SheetFooter>
        )}
      </SheetContent>
      <UnsavedChangesDialog
        open={isUnsavedDialogOpen}
        onOpenChange={setIsUnsavedDialogOpen}
        onStay={() => setIsUnsavedDialogOpen(false)}
        onSave={handleSaveAndClose}
        onDiscard={() => void handleDiscard()}
      />
      <ConfirmDeleteDialog
        open={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        onConfirm={() => void handleDelete()}
        title={t("delete-confirm-title")}
        description={t("delete-confirm-description")}
        cancelText={t("delete-confirm-cancel")}
        confirmText={t("delete-confirm-confirm")}
      />
    </Sheet>
  );
};
