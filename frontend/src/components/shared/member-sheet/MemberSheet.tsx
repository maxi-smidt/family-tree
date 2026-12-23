import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Member } from "@/types/member";
import { useEffect, useId, useRef, useState } from "react";
import { ViewMode } from "./ViewMode";
import { ADD_ANOTHER, EditMode, SaveStatus, SUBMIT_INTENT } from "./EditMode";
import { RelativeFields } from "./RelativeFields";
import { Button } from "@/components/ui/button";
import { Check, ChevronLeft, CircleAlert, Eye, Pencil, X } from "lucide-react";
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
import { useDeferredStoreLoad } from "@/hooks/useDeferredStoreLoad";
import { useNavigationStore } from "@/hooks/useNavigationStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { useMemberEditors } from "@/hooks/usePresenceStore";
import { UnsavedChangesDialog } from "@/components/shared/dialog/UnsavedChangesDialog";
import { Spinner } from "@/components/ui/spinner";
import { MemberSheetTab } from "@/utils/memberSheetState";
import { getMemberFullName } from "@/utils/memberUtils";
import type { NewRelative } from "@/utils/relatives";
import { toast } from "sonner";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  member: Member | null;
  initialEditMode?: boolean;
  canEdit?: boolean;
  isNewMember?: boolean;
  onDiscardNewMember?: () => Promise<void> | void;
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
  /** Standalone creation panels leave the background profile's URL alone. */
  syncNavigation?: boolean;
};

export const MemberSheet = ({
  isOpen,
  onClose,
  member,
  initialEditMode = false,
  canEdit = true,
  isNewMember = false,
  onDiscardNewMember,
  onSaveNewMember,
  relative = null,
  onRelativeChange,
  onConnectExisting,
  canAddAnother = true,
  onOpenMember,
  syncNavigation = true,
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
  const tasksEnabled = !restrictions?.includes("tasks");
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
  const [isEditMode, setIsEditMode] = useState(initialEditMode);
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
  const flushAutosaveRef = useRef<() => Promise<void>>(async () => {});
  // A new person only exists in this form until "Create", so there is no view
  // mode to switch to: leaving the form would throw the typed input away.
  const isViewingEditMode = isNewMember || (canEdit && isEditMode);
  // A new person's form has no tabs.
  const activeTab: MemberSheetTab =
    !isNewMember && savedSheetState && savedSheetState.memberId === member?.id
      ? savedSheetState.tab
      : "identity";
  const editors = useMemberEditors(member?.id);
  const isMobile = useIsMobile();

  useEffect(() => {
    setIsEditMode(canEdit ? initialEditMode : false);
  }, [canEdit, initialEditMode, isOpen]);

  // Each new person starts with an empty form.
  useEffect(() => setExistingId(null), [member?.id]);

  // Record the member on screen (and view/edit mode) in the sheet store, which
  // the URL mirrors. Only this sheet's own transitions write: when the store
  // changes from outside (Back/forward naming another member), the canvas
  // switches the sheet first and this then records it — reacting to the
  // store here too would fight that switch.
  const recordedSheetRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen || !member || isNewMember || !workspaceId) {
      recordedSheetRef.current = null;
      return;
    }
    const mode = isViewingEditMode ? "edit" : "view";
    const key = `${workspaceId}:${member.id}:${mode}`;
    if (recordedSheetRef.current === key) return;
    recordedSheetRef.current = key;
    const saved = useMemberSheetStore.getState().openSheets[workspaceId];
    setOpenSheet(workspaceId, {
      memberId: member.id,
      tab: saved?.memberId === member.id ? saved.tab : "identity",
      mode,
    });
  }, [
    isNewMember,
    isOpen,
    isViewingEditMode,
    member?.id,
    setOpenSheet,
    workspaceId,
  ]);

  // Fetch full member detail when the sheet opens for an existing member. The
  // spinner is skipped when it is already up to date.
  const detail = useMemberDetail(
    member?.id,
    isOpen && !!member && !isNewMember,
  );

  // Defer secondary-domain stores until the sheet opens for an existing member.
  // Passing `|| !isOpen || isNewMember` makes the shared hook a no-op while the
  // sheet is closed or showing an unsaved new member.
  useDeferredStoreLoad(
    eventsInitialized || !isOpen || isNewMember,
    refreshEvents,
  );
  useDeferredStoreLoad(
    storiesInitialized || !isOpen || isNewMember,
    refreshStories,
  );
  useDeferredStoreLoad(
    tasksInitialized || !tasksEnabled || !isOpen || isNewMember,
    refreshTasks,
  );
  useDeferredStoreLoad(
    documentsInitialized || !isOpen || isNewMember,
    refreshDocuments,
  );
  useDeferredStoreLoad(
    galleryInitialized || !isOpen || isNewMember,
    refreshGalleryImages,
  );

  if (!member) return null;

  const handleTabChange = (tab: MemberSheetTab) => {
    if (isNewMember || !workspaceId) return;
    setOpenSheet(workspaceId, {
      memberId: member.id,
      tab,
      mode: isViewingEditMode ? "edit" : "view",
    });
  };

  const closeSheet = async () => {
    if (!isNewMember) await flushAutosaveRef.current();
    if (workspaceId && syncNavigation) clearOpenSheet(workspaceId);
    onClose();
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
    if (isNewMember && onDiscardNewMember) {
      await onDiscardNewMember();
    }
    await closeSheet();
  };

  const handleDiscard = async () => {
    if (isNewMember && onDiscardNewMember) {
      await onDiscardNewMember();
    }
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
  const handleShowLocationOnMap = async (
    location: string,
    memberId: string,
  ) => {
    await closeSheet();
    setMapFocus({ location, memberId });
    navigateTo("map-view");
  };

  const handleModeToggle = async () => {
    if (isViewingEditMode) {
      await flushAutosaveRef.current();
    }
    setIsEditMode((value) => !value);
  };

  const anchorName = anchor ? getMemberFullName(anchor) : "";
  const title = !isViewingEditMode
    ? t("detail-title")
    : !isNewMember
      ? t("edit-title")
      : relative
        ? tRelative(`title.${relative.kind}`, { name: anchorName })
        : tRelative("title.person");
  const description = !isViewingEditMode
    ? t("detail-description")
    : isNewMember
      ? tRelative("description")
      : t("edit-description");

  return (
    <Sheet
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) void handleCloseRequest();
      }}
    >
      <SheetContent
        data-new-person={isNewMember ? "" : undefined}
        className="w-full max-w-full gap-0 sm:w-[30rem] sm:max-w-none"
        showCloseButton={false}
        overlayClassName="bg-foreground/5"
        onOpenAutoFocus={(e) => {
          if (isViewingEditMode) {
            e.preventDefault();
            requestAnimationFrame(() => {
              document.getElementById("firstName")?.focus();
            });
          }
        }}
      >
        {isMobile ? (
          // Phones: a full-screen profile with a back button, the title
          // centred and editing behind one icon.
          <SheetHeader className="flex-row items-center gap-1 px-1 py-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label={t("back")}
              onClick={() => void handleCloseRequest()}
            >
              <ChevronLeft className="size-5" />
            </Button>
            <div className="min-w-0 flex-1 text-center">
              <SheetTitle className="truncate text-[15px] font-semibold">
                {title}
              </SheetTitle>
              <SheetDescription className="sr-only">
                {description}
              </SheetDescription>
              {editors.length > 0 && (
                <div className="mt-0.5 flex items-center justify-center gap-1.5 text-xs font-medium text-warning">
                  <Pencil className="size-3 shrink-0" />
                  <span className="truncate">
                    {t("presence-editing", {
                      name: editors.map((e) => e.displayName).join(", "),
                    })}
                  </span>
                </div>
              )}
            </div>
            {canEdit && !isNewMember ? (
              <Button
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={
                  isViewingEditMode ? t("toggle-view") : t("toggle-edit")
                }
                onClick={() => void handleModeToggle()}
              >
                {isViewingEditMode ? <Check /> : <Pencil />}
              </Button>
            ) : (
              <span className="size-11" aria-hidden="true" />
            )}
          </SheetHeader>
        ) : (
          <SheetHeader className="flex-row items-center gap-2 border-b px-5 py-3">
            <div className="min-w-0 flex-1">
              <SheetTitle className="truncate text-sm font-semibold text-muted-foreground">
                {title}
              </SheetTitle>
              <SheetDescription className="sr-only">
                {description}
              </SheetDescription>
              {editors.length > 0 && (
                <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-warning">
                  <Pencil className="size-3 shrink-0" />
                  <span className="truncate">
                    {t("presence-editing", {
                      name: editors.map((e) => e.displayName).join(", "),
                    })}
                  </span>
                </div>
              )}
            </div>
            {canEdit && !isNewMember && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleModeToggle()}
              >
                {isViewingEditMode ? <Eye /> : <Pencil />}
                {isViewingEditMode ? t("toggle-view") : t("toggle-edit")}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("close")}
              onClick={() => void handleCloseRequest()}
            >
              <X />
            </Button>
          </SheetHeader>
        )}

        <div className="relative flex-1 overflow-hidden flex flex-col">
          <div className="px-4 pb-4 overflow-y-auto flex-1">
            {detail.status === "failed" && (
              <div
                role="alert"
                className="mb-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
              >
                <CircleAlert className="size-4 shrink-0 text-destructive" />
                <span className="min-w-0 flex-1">{t("detail-error")}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={detail.retrying}
                  onClick={() => void detail.retry()}
                >
                  {t("detail-retry")}
                </Button>
              </div>
            )}
            {detail.status === "loading" ? (
              <div className="flex items-center justify-center py-8 text-muted-foreground gap-2">
                <Spinner className="size-5" />
                <span className="text-sm">{t("loading-detail")}</span>
              </div>
            ) : isViewingEditMode ? (
              <>
                {isNewMember && relative && onRelativeChange && (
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
                <div hidden={!!existing}>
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
                        toast.success(
                          tRelative("added", { name: getMemberFullName(data) }),
                        );
                      } else {
                        await closeSheet();
                      }
                    }}
                    onDirtyChange={setIsDirty}
                    onSaveStatusChange={setSaveStatus}
                    onAutosaveFlush={(flush) => {
                      flushAutosaveRef.current = flush;
                    }}
                    activeTab={activeTab}
                    onTabChange={handleTabChange}
                    detailReady={detail.status === "ready"}
                  />
                </div>
              </>
            ) : (
              <ViewMode
                member={member}
                onShowLocationOnMap={(location, memberId) => {
                  void handleShowLocationOnMap(location, memberId);
                }}
                activeTab={activeTab}
                onTabChange={handleTabChange}
                onOpenMember={onOpenMember}
              />
            )}
          </div>
        </div>

        {isViewingEditMode && (
          <SheetFooter className="mt-auto p-4 border-t bg-background gap-2">
            {isNewMember ? (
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
            ) : (
              <div className="flex items-center justify-between">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => setIsDeleteDialogOpen(true)}
                >
                  {t("delete")}
                </Button>
                {saveStatus === "saving" && (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Spinner className="size-3.5" />
                    {t("saving")}
                  </span>
                )}
                {saveStatus === "saved" && (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Check className="size-3.5" />
                    {t("saved")}
                  </span>
                )}
                {saveStatus === "error" && (
                  <span className="flex items-center gap-1.5 text-xs text-destructive">
                    <CircleAlert className="size-3.5" />
                    {t("save-error")}
                  </span>
                )}
              </div>
            )}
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
