import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { formatDate } from "@/utils/dateUtils";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  Copy,
  Crown,
  Globe,
  Link,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useWorkspaceSharingStore } from "@/hooks/useWorkspaceSharingStore";
import { ACCESS_PRESETS, levelsOf } from "@/utils/accessLevels";
import { AccessLevelsPicker } from "./AccessLevelsPicker";
import { cn } from "@/lib/utils";
import { SectionDB } from "@/types/section";
import {
  AccessLevels,
  ShareCandidate,
  ShareRole,
  Workspace,
  WorkspaceAccess,
  WorkspaceInvitation,
} from "@/types/workspace";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";

type Props = {
  tree: Workspace;
  section?: SectionDB;
  isOpen: boolean;
  onClose: () => void;
  onTreeUpdated?: (tree: Workspace) => void;
};

/** ``sectionId`` null = share the whole workspace (#1100). */
type StagedUser = ShareCandidate & {
  levels: AccessLevels;
  sectionId: string | null;
};

const WHOLE_WORKSPACE = "__workspace__";

export const ShareTreeDialog = ({
  tree,
  section,
  isOpen,
  onClose,
  onTreeUpdated,
}: Props) => {
  const { t } = useTranslation(undefined, { keyPrefix: "dialog.share-tree" });
  const isOwner = tree.role === "owner";
  const sectionId = section?.id ?? null;
  const canShareWorkspace = isOwner && !sectionId;

  // Hold the latest tree props so the open-time effect can initialize from them
  // without re-running (and re-fetching) when the tree object changes while the
  // dialog is already open — e.g. after toggling public access, which otherwise
  // flickers the dialog as the confirmation closes (#517).
  const treeRef = useRef(tree);
  treeRef.current = tree;

  const access = useWorkspaceSharingStore((state) => state.access);
  const candidates = useWorkspaceSharingStore((state) => state.candidates);
  const sections = useWorkspaceSharingStore((state) => state.sections);
  const invitations = useWorkspaceSharingStore((state) => state.invitations);
  const loadSharing = useWorkspaceSharingStore((state) => state.load);
  const grantAccess = useWorkspaceSharingStore((state) => state.grantAccess);
  const revokeAccess = useWorkspaceSharingStore((state) => state.revokeAccess);
  const updateMemberLevels = useWorkspaceSharingStore(
    (state) => state.updateMemberLevels,
  );
  const transferOwnership = useWorkspaceSharingStore(
    (state) => state.transferOwnership,
  );
  const revertTransfer = useWorkspaceSharingStore(
    (state) => state.revertTransfer,
  );
  const createInvitation = useWorkspaceSharingStore(
    (state) => state.createInvitation,
  );
  const revokeInvitation = useWorkspaceSharingStore(
    (state) => state.revokeInvitation,
  );
  const setPublicAccess = useWorkspaceSharingStore(
    (state) => state.setPublicAccess,
  );
  const setPublicHideLiving = useWorkspaceSharingStore(
    (state) => state.setPublicHideLiving,
  );
  const setPublicPassword = useWorkspaceSharingStore(
    (state) => state.setPublicPassword,
  );
  const [activeTab, setActiveTab] = useState("people");
  const [staged, setStaged] = useState<StagedUser[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [transferTo, setTransferTo] = useState("");
  const [confirmTransferOpen, setConfirmTransferOpen] = useState(false);
  const [retainAccess, setRetainAccess] = useState(false);
  const [retainRole, setRetainRole] = useState<ShareRole>("viewer");

  // Invitations state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<ShareRole>("editor");
  const [inviteExpiry, setInviteExpiry] = useState<string>("never");
  const [creatingInvite, setCreatingInvite] = useState(false);

  // Public access state
  const [publicRole, setPublicRole] = useState<"viewer" | null>(
    tree.public_role ?? null,
  );
  const [confirmPublicOpen, setConfirmPublicOpen] = useState(false);
  const [pendingPublicRole, setPendingPublicRole] = useState<"viewer" | null>(
    null,
  );
  const [publicPasswordProtected, setPublicPasswordProtected] =
    useState<boolean>(tree.public_password_protected ?? false);
  const [publicHideLiving, setHideLiving] = useState<boolean>(
    tree.public_hide_living ?? true,
  );
  const [publicPasswordInput, setPublicPasswordInput] = useState("");
  const publicPasswordError = useMemo(() => {
    if (!publicPasswordInput) return null;
    if (publicPasswordInput.length < 8) {
      return t("public.password.too-short");
    }
    if (new TextEncoder().encode(publicPasswordInput).length > 72) {
      return t("public.password.too-long");
    }
    return null;
  }, [publicPasswordInput, t]);

  const visibleAccess = sectionId
    ? access.filter(
        (grant) => !grant.section_id || grant.section_id === sectionId,
      )
    : access;
  const availableCandidates = sectionId
    ? candidates.filter(
        (candidate) =>
          !visibleAccess.some((grant) => grant.user_id === candidate.user_id),
      )
    : candidates;

  // Any active user other than the current owner is an eligible new owner:
  // existing members plus the share candidates (users without access yet).
  const transferTargets = useMemo(
    () =>
      [
        ...access
          .filter((a) => a.role !== "owner")
          .map((a) => ({ user_id: a.user_id, username: a.username })),
        ...candidates,
      ].sort((a, b) => a.username.localeCompare(b.username)),
    [access, candidates],
  );

  const reload = useCallback(async () => {
    await loadSharing(tree.id, {
      includeInvitations: canShareWorkspace,
    });
  }, [tree.id, canShareWorkspace, loadSharing]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab("people");
      setPickerOpen(false);
      setStaged([]);
      setTransferTo("");
      setRetainAccess(false);
      setRetainRole("viewer");
      setInviteEmail("");
      setInviteRole("editor");
      setInviteExpiry("never");
      setPublicRole(treeRef.current.public_role ?? null);
      setPublicPasswordProtected(
        treeRef.current.public_password_protected ?? false,
      );
      setHideLiving(treeRef.current.public_hide_living ?? true);
      setPublicPasswordInput("");
      void reload();
    }
  }, [isOpen, reload, sectionId]);

  const toggleStaged = (candidate: ShareCandidate) => {
    setStaged((prev) =>
      prev.some((s) => s.user_id === candidate.user_id)
        ? prev.filter((s) => s.user_id !== candidate.user_id)
        : [...prev, { ...candidate, levels: ACCESS_PRESETS.editor, sectionId }],
    );
  };

  const setStagedLevels = (userId: string, levels: AccessLevels) => {
    setStaged((prev) =>
      prev.map((s) => (s.user_id === userId ? { ...s, levels } : s)),
    );
  };

  const setStagedSection = (userId: string, sectionId: string | null) => {
    setStaged((prev) =>
      prev.map((s) => (s.user_id === userId ? { ...s, sectionId } : s)),
    );
  };

  const sectionName = (sectionId: string) =>
    sections.find((section) => section.id === sectionId)?.name ??
    t("scope-unknown-section");

  const handleShare = async () => {
    try {
      for (const s of staged) {
        // Share first (creating the grant), then set its levels (#1101).
        const role = Object.values(s.levels).includes("edit")
          ? "editor"
          : "viewer";
        await grantAccess(
          tree.id,
          s.username,
          role,
          s.sectionId ? [s.sectionId] : undefined,
        );
        await updateMemberLevels(tree.id, s.user_id, s.levels, s.sectionId);
      }
      setStaged([]);
      await reload();
      toast.success(t("shared"));
    } catch (err) {
      console.error(err);
      toast.error(t("share-error"));
    }
  };

  const handleLevelsChange = async (
    member: WorkspaceAccess,
    levels: AccessLevels,
  ) => {
    try {
      const updated = await updateMemberLevels(
        tree.id,
        member.user_id,
        levels,
        member.section_id,
      );
      useWorkspaceSharingStore.setState({ access: updated });
    } catch (err) {
      console.error(err);
      toast.error(t("access.error"));
    }
  };

  const handleRevoke = async (member: WorkspaceAccess) => {
    try {
      await revokeAccess(tree.id, member.user_id, member.section_id);
      await reload();
    } catch (err) {
      console.error(err);
      toast.error(t("revoke-error"));
    }
  };

  const showUndoToast = (
    workspaceId: string,
    workspaceName: string,
    username: string,
    undoAvailableUntil: string,
  ) => {
    const deadline = new Date(undoAvailableUntil).getTime();
    const toastId = `transfer-undo-${workspaceId}`;
    let cancelled = false;

    const renderToast = () => {
      if (cancelled) return;
      const remaining = Math.max(0, Math.round((deadline - Date.now()) / 1000));
      if (remaining <= 0) {
        toast.dismiss(toastId);
        return;
      }
      toast(t("transfer-undo-title"), {
        id: toastId,
        description: t("transfer-undo-description", {
          name: workspaceName,
          username,
        }),
        duration: deadline - Date.now() + 500,
        onDismiss: () => {
          cancelled = true;
        },
        onAutoClose: () => {
          cancelled = true;
        },
        action: {
          label: t("transfer-undo-button", { seconds: remaining }),
          onClick: () => {
            cancelled = true;
            void revertTransfer(workspaceId)
              .then(() => {
                toast.dismiss(toastId);
                toast.success(t("transfer-reverted"));
                void useWorkspaceStore.getState().loadTrees();
              })
              .catch(() => {
                cancelled = false;
                toast.error(t("transfer-revert-error"));
              });
          },
        },
      });
      setTimeout(renderToast, 1000);
    };
    renderToast();
  };

  const handleTransfer = async () => {
    try {
      const result = await transferOwnership(
        tree.id,
        transferTo,
        retainAccess ? retainRole : undefined,
      );
      setConfirmTransferOpen(false);
      setTransferTo("");
      await useWorkspaceStore.getState().loadTrees();
      onClose();
      if (result.undo_available_until) {
        showUndoToast(
          tree.id,
          tree.name,
          transferTo,
          result.undo_available_until,
        );
      } else {
        toast.success(t("transfer-success"));
      }
    } catch (err) {
      console.error(err);
      toast.error(t("transfer-error"));
    }
  };

  const handleCreateInvite = async () => {
    setCreatingInvite(true);
    try {
      const expiresInDays =
        inviteExpiry === "never" ? undefined : inviteExpiry === "7" ? 7 : 30;
      await createInvitation(tree.id, {
        email: inviteEmail || undefined,
        role: inviteRole,
        expiresInDays,
      });
      setInviteEmail("");
      setInviteRole("editor");
      setInviteExpiry("never");
      await reload();
    } catch (err) {
      console.error(err);
      toast.error(t("invites.create-error"));
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvite = async (invitationId: string) => {
    try {
      await revokeInvitation(tree.id, invitationId);
      await reload();
    } catch (err) {
      console.error(err);
      toast.error(t("invites.revoke-error"));
    }
  };

  const handleCopyLink = (token: string) => {
    const url = `${window.location.origin}/#invite=${token}`;
    void navigator.clipboard.writeText(url);
    toast.success(t("invites.link-copied"));
  };

  const handlePublicToggle = (checked: boolean) => {
    setPendingPublicRole(checked ? "viewer" : null);
    setConfirmPublicOpen(true);
  };

  const handlePublicOpenChange = (open: boolean) => {
    setConfirmPublicOpen(open);
    if (!open) {
      setPendingPublicRole(null);
    }
  };

  const handleTransferOpenChange = (open: boolean) => {
    setConfirmTransferOpen(open);
    if (!open) {
      setTransferTo("");
    }
  };

  const handlePublicConfirm = async () => {
    try {
      const updated = await setPublicAccess(tree.id, pendingPublicRole);
      setPublicRole(updated.public_role ?? null);
      setHideLiving(updated.public_hide_living ?? true);
      // Disabling public access clears the password server-side.
      setPublicPasswordProtected(updated.public_password_protected ?? false);
      onTreeUpdated?.(updated);
      setConfirmPublicOpen(false);
    } catch (err) {
      console.error(err);
      toast.error(t("public.error"));
      setConfirmPublicOpen(false);
    }
  };

  const handleHideLivingToggle = async (hideLiving: boolean) => {
    setHideLiving(hideLiving);
    try {
      onTreeUpdated?.(await setPublicHideLiving(tree.id, hideLiving));
    } catch (err) {
      console.error(err);
      setHideLiving(!hideLiving);
      toast.error(t("public.error"));
    }
  };

  const handleSetPublicPassword = async () => {
    if (publicPasswordError) return;
    try {
      const updated = await setPublicPassword(tree.id, publicPasswordInput);
      setPublicPasswordProtected(updated.public_password_protected ?? false);
      setPublicPasswordInput("");
      onTreeUpdated?.(updated);
      toast.success(t("public.password.saved"));
    } catch (err) {
      console.error(err);
      toast.error(t("public.password.error"));
    }
  };

  const handleRemovePublicPassword = async () => {
    try {
      const updated = await setPublicPassword(tree.id, null);
      setPublicPasswordProtected(updated.public_password_protected ?? false);
      setPublicPasswordInput("");
      onTreeUpdated?.(updated);
      toast.success(t("public.password.removed"));
    } catch (err) {
      console.error(err);
      toast.error(t("public.password.error"));
    }
  };

  const inviteStatusBadge = (status: WorkspaceInvitation["status"]) => {
    const variants: Record<
      WorkspaceInvitation["status"],
      "default" | "secondary" | "destructive" | "outline"
    > = {
      pending: "default",
      accepted: "secondary",
      revoked: "destructive",
      expired: "outline",
    };
    return (
      <Badge variant={variants[status]}>{t(`invites.status-${status}`)}</Badge>
    );
  };

  const publicLink = `${window.location.origin}/#public=${tree.id}`;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex h-[600px] max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[560px]"
        onInteractOutside={(e) => {
          // The public-access / transfer confirmations render as sibling
          // AlertDialog portals. Radix treats a pointer-down or focus change
          // inside them as an interaction "outside" this dialog and would
          // dismiss it — closing the share dialog on cancel, or setting the
          // tree to null then back on confirm (replaying the open animation).
          // Keep the share dialog open for any interaction originating from a
          // nested alert dialog. (#517)
          const target = e.target as Element | null;
          if (target?.closest?.('[data-slot^="alert-dialog"]')) {
            e.preventDefault();
          }
        }}
      >
        <DialogHeader className="shrink-0 px-6 pt-6 pb-5 text-left">
          <DialogTitle className="pr-6 leading-snug break-words">
            {t("title", { name: section?.name ?? tree.name })}
          </DialogTitle>
          <DialogDescription>
            {section
              ? t("section-description", { name: tree.name })
              : t("description")}
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="min-h-0 flex-1 gap-0"
        >
          <div hidden={!canShareWorkspace} className="shrink-0 px-6 pb-4">
            <TabsList className="w-full" aria-label={t("sharing-method")}>
              <TabsTrigger
                value="people"
                className="px-1 text-xs sm:px-2 sm:text-sm [&_svg]:hidden sm:[&_svg]:block"
              >
                <Users />
                {t("tabs.people")}
              </TabsTrigger>
              {canShareWorkspace && (
                <>
                  <TabsTrigger
                    value="invite"
                    className="px-1 text-xs sm:px-2 sm:text-sm [&_svg]:hidden sm:[&_svg]:block"
                  >
                    <Link />
                    {t("tabs.invite")}
                  </TabsTrigger>
                  <TabsTrigger
                    value="public"
                    className="px-1 text-xs sm:px-2 sm:text-sm [&_svg]:hidden sm:[&_svg]:block"
                  >
                    <Globe />
                    {t("tabs.public")}
                  </TabsTrigger>
                </>
              )}
            </TabsList>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-5 [scrollbar-gutter:stable]">
            <TabsContent value="people" className="space-y-5">
              <div className="space-y-3">
                <p className="text-sm font-medium">{t("add-people")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("friends-only-hint")}
                </p>

                <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      role="combobox"
                      aria-label={t("select-users")}
                      aria-expanded={pickerOpen}
                      className="w-full justify-between font-normal"
                      disabled={availableCandidates.length === 0}
                    >
                      <span className="flex items-center gap-2 text-muted-foreground">
                        <UserPlus className="h-4 w-4" />
                        {availableCandidates.length === 0
                          ? t("no-candidates")
                          : t("select-users")}
                      </span>
                      <ChevronsUpDown className="h-4 w-4 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    className="w-[var(--radix-popover-trigger-width)] p-0"
                    align="start"
                  >
                    <Command>
                      <CommandInput placeholder={t("search-placeholder")} />
                      <CommandList>
                        <CommandEmpty>{t("no-users")}</CommandEmpty>
                        <CommandGroup>
                          {availableCandidates.map((c) => {
                            const isStaged = staged.some(
                              (s) => s.user_id === c.user_id,
                            );
                            return (
                              <CommandItem
                                key={c.user_id}
                                value={c.username}
                                onSelect={() => toggleStaged(c)}
                              >
                                <Check
                                  className={cn(
                                    "mr-2 h-4 w-4",
                                    isStaged ? "opacity-100" : "opacity-0",
                                  )}
                                />
                                {c.username}
                              </CommandItem>
                            );
                          })}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>

                {staged.length > 0 && (
                  <div className="space-y-2">
                    {staged.map((s) => (
                      <div
                        key={s.user_id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-2"
                      >
                        <span className="min-w-0 truncate text-sm font-medium">
                          {s.username}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {!section && sections.length > 0 && (
                            <Select
                              value={s.sectionId ?? WHOLE_WORKSPACE}
                              onValueChange={(v) =>
                                setStagedSection(
                                  s.user_id,
                                  v === WHOLE_WORKSPACE ? null : v,
                                )
                              }
                            >
                              <SelectTrigger
                                size="sm"
                                className="w-40"
                                aria-label={t("scope-label")}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={WHOLE_WORKSPACE}>
                                  {t("scope-workspace")}
                                </SelectItem>
                                {sections.map((section) => (
                                  <SelectItem
                                    key={section.id}
                                    value={section.id}
                                  >
                                    {section.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                          <AccessLevelsPicker
                            levels={s.levels}
                            onChange={(levels) =>
                              setStagedLevels(s.user_id, levels)
                            }
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => toggleStaged(s)}
                            title={t("remove")}
                            aria-label={t("remove")}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))}

                    <Button className="w-full" onClick={handleShare}>
                      {t("share-button", { count: staged.length })}
                    </Button>
                  </div>
                )}
              </div>

              {/* People who already have access */}
              <div className="space-y-2 border-t pt-5">
                <p className="text-sm font-medium">{t("current-access")}</p>
                <div className="divide-y">
                  {visibleAccess.map((a) => (
                    <div
                      key={`${a.user_id}:${a.section_id ?? ""}`}
                      className="flex flex-wrap items-center justify-between gap-2 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {a.username}
                        </p>
                        {a.role !== "owner" &&
                          (section || sections.length > 0 || a.section_id) && (
                            <p className="truncate text-xs text-muted-foreground">
                              {a.section_id
                                ? sectionName(a.section_id)
                                : t(
                                    section
                                      ? "scope-workspace-inherited"
                                      : "scope-workspace",
                                  )}
                            </p>
                          )}
                      </div>
                      {a.role === "owner" ? (
                        <Badge variant="secondary">{t("role-owner")}</Badge>
                      ) : (
                        <div className="flex items-center gap-2">
                          <AccessLevelsPicker
                            levels={levelsOf(a)}
                            onChange={(levels) => handleLevelsChange(a, levels)}
                            disabled={
                              !isOwner || Boolean(section && !a.section_id)
                            }
                          />
                          {(!section || a.section_id) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRevoke(a)}
                              title={t("revoke")}
                              aria-label={t("revoke")}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {canShareWorkspace && (
                <details className="group border-t pt-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                    {t("transfer-title")}
                    <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                  </summary>
                  <div className="mt-4 space-y-3">
                    <p className="text-xs text-muted-foreground">
                      {t("transfer-hint")}
                    </p>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Select
                        value={transferTo}
                        onValueChange={setTransferTo}
                        disabled={transferTargets.length === 0}
                      >
                        <SelectTrigger
                          className="w-full min-w-0 sm:w-auto sm:flex-1"
                          aria-label={t("transfer-select")}
                        >
                          <SelectValue
                            className="min-w-0"
                            placeholder={
                              transferTargets.length === 0
                                ? t("transfer-no-targets")
                                : t("transfer-select")
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {transferTargets.map((u) => (
                            <SelectItem key={u.user_id} value={u.username}>
                              {u.username}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        variant="outline"
                        className="w-full sm:w-auto"
                        disabled={!transferTo}
                        onClick={() => {
                          setConfirmTransferOpen(true);
                        }}
                      >
                        <Crown className="h-4 w-4" />
                        {t("transfer-button")}
                      </Button>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm">{t("transfer-retain-toggle")}</p>
                        <p className="text-xs text-muted-foreground">
                          {t("transfer-retain-hint")}
                        </p>
                      </div>
                      <Switch
                        aria-label={t("transfer-retain-toggle")}
                        checked={retainAccess}
                        onCheckedChange={setRetainAccess}
                      />
                    </div>
                    {retainAccess && (
                      <div className="flex items-center gap-2">
                        <p className="text-sm flex-1">
                          {t("transfer-retain-role-label")}
                        </p>
                        <Select
                          value={retainRole}
                          onValueChange={(v) => setRetainRole(v as ShareRole)}
                        >
                          <SelectTrigger className="w-32">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="viewer">
                              {t("role-viewer")}
                            </SelectItem>
                            <SelectItem value="editor">
                              {t("role-editor")}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                </details>
              )}
            </TabsContent>
            {canShareWorkspace && (
              <>
                <TabsContent value="invite">
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <Link className="h-4 w-4 text-muted-foreground" />
                      <p className="text-sm font-medium">
                        {t("invites.title")}
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("invites.description")}
                    </p>

                    {/* Create invite form */}
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <label
                          htmlFor="invite-email"
                          className="text-sm font-medium"
                        >
                          {t("invites.email-label")}
                        </label>
                        <Input
                          id="invite-email"
                          placeholder={t("invites.email-placeholder")}
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          type="email"
                        />
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <label
                            htmlFor="invite-role"
                            className="text-sm font-medium"
                          >
                            {t("invites.role-label")}
                          </label>
                          <Select
                            value={inviteRole}
                            onValueChange={(v) => setInviteRole(v as ShareRole)}
                          >
                            <SelectTrigger id="invite-role" className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="editor">
                                {t("role-editor")}
                              </SelectItem>
                              <SelectItem value="viewer">
                                {t("role-viewer")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <label
                            htmlFor="invite-expiry"
                            className="text-sm font-medium"
                          >
                            {t("invites.expiry-label")}
                          </label>
                          <Select
                            value={inviteExpiry}
                            onValueChange={setInviteExpiry}
                          >
                            <SelectTrigger
                              id="invite-expiry"
                              className="w-full"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="never">
                                {t("invites.expiry-never")}
                              </SelectItem>
                              <SelectItem value="7">
                                {t("invites.expiry-7d")}
                              </SelectItem>
                              <SelectItem value="30">
                                {t("invites.expiry-30d")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <Button
                        className="w-full"
                        onClick={handleCreateInvite}
                        disabled={creatingInvite}
                      >
                        {t("invites.create-button")}
                      </Button>
                    </div>

                    {/* Existing invitations */}
                    {invitations.length > 0 ? (
                      <div className="space-y-2">
                        {invitations.map((inv) => (
                          <div
                            key={inv.id}
                            className="flex items-center justify-between rounded-md border p-2 text-sm"
                          >
                            <div className="flex flex-col gap-1 min-w-0">
                              <div className="flex items-center gap-2">
                                {inviteStatusBadge(inv.status)}
                                <span className="text-xs text-muted-foreground capitalize">
                                  {t(`role-${inv.role}`)}
                                </span>
                                {inv.email && (
                                  <span className="text-xs text-muted-foreground truncate">
                                    {inv.email}
                                  </span>
                                )}
                              </div>
                              {inv.expires_at && inv.status === "pending" && (
                                <span className="text-xs text-muted-foreground">
                                  {formatDate(inv.expires_at)}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {inv.token && inv.status === "pending" && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleCopyLink(inv.token!)}
                                  title={t("invites.copy-link")}
                                  aria-label={t("invites.copy-link")}
                                >
                                  <Copy className="h-4 w-4" />
                                </Button>
                              )}
                              {inv.status === "pending" && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleRevokeInvite(inv.id)}
                                  title={t("invites.revoke")}
                                  aria-label={t("invites.revoke")}
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {t("invites.none-yet")}
                      </p>
                    )}
                  </div>
                </TabsContent>
                <TabsContent value="public">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Globe className="h-4 w-4 text-muted-foreground" />
                        <p className="text-sm font-medium">
                          {t("public.title")}
                        </p>
                      </div>
                      <Switch
                        aria-label={t("public.title")}
                        checked={publicRole === "viewer"}
                        onCheckedChange={handlePublicToggle}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("public.hint")}
                    </p>
                    {publicRole === "viewer" && (
                      <>
                        <div className="flex w-full items-center gap-2 rounded-md border bg-muted/50 p-2">
                          <span className="flex-1 min-w-0 truncate text-xs text-muted-foreground">
                            {publicLink}
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              void navigator.clipboard.writeText(publicLink);
                              toast.success(t("invites.link-copied"));
                            }}
                          >
                            <Copy className="h-4 w-4" />
                            {t("invites.copy-link")}
                          </Button>
                        </div>

                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">
                              {t("public.hide-living")}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {t("public.hide-living-hint")}
                            </p>
                          </div>
                          <Switch
                            aria-label={t("public.hide-living")}
                            checked={publicHideLiving}
                            onCheckedChange={(checked) =>
                              void handleHideLivingToggle(checked)
                            }
                          />
                        </div>

                        <div className="space-y-2">
                          <p className="text-xs text-muted-foreground">
                            {t("public.password.hint")}
                          </p>
                          {publicPasswordProtected && (
                            <div className="flex items-center justify-between rounded-md border bg-muted/50 p-2">
                              <span className="text-xs font-medium">
                                {t("public.password.protected")}
                              </span>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={handleRemovePublicPassword}
                              >
                                {t("public.password.remove")}
                              </Button>
                            </div>
                          )}
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <Input
                              type="password"
                              placeholder={t("public.password.placeholder")}
                              value={publicPasswordInput}
                              onChange={(e) =>
                                setPublicPasswordInput(e.target.value)
                              }
                              aria-label={t("public.password.placeholder")}
                              minLength={8}
                              maxLength={72}
                              aria-invalid={Boolean(publicPasswordError)}
                              aria-describedby={
                                publicPasswordError
                                  ? "public-password-error"
                                  : undefined
                              }
                            />
                            <Button
                              variant="outline"
                              disabled={
                                !publicPasswordInput || !!publicPasswordError
                              }
                              onClick={handleSetPublicPassword}
                            >
                              {publicPasswordProtected
                                ? t("public.password.update")
                                : t("public.password.set")}
                            </Button>
                          </div>
                          {publicPasswordError ? (
                            <p
                              id="public-password-error"
                              className="text-xs text-destructive"
                            >
                              {publicPasswordError}
                            </p>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              {t("public.password.requirements")}
                            </p>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </TabsContent>
              </>
            )}
          </div>
        </Tabs>
        <DialogFooter className="shrink-0 border-t px-6 py-4">
          <Button variant="outline" onClick={onClose}>
            {t("done")}
          </Button>
        </DialogFooter>
      </DialogContent>

      {/* Transfer confirmation */}
      <AlertDialog
        open={confirmTransferOpen}
        onOpenChange={handleTransferOpenChange}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("transfer-confirm-title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("transfer-confirm-description", {
                username: transferTo,
                name: tree.name,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t("transfer-confirm-cancel")}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleTransfer}>
              {t("transfer-confirm-action")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Public access confirmation */}
      <AlertDialog
        open={confirmPublicOpen}
        onOpenChange={handlePublicOpenChange}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingPublicRole === "viewer"
                ? t("public.confirm-enable-title")
                : t("public.confirm-disable-title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingPublicRole === "viewer"
                ? t("public.confirm-enable-description")
                : t("public.confirm-disable-description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t("transfer-confirm-cancel")}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handlePublicConfirm}>
              {pendingPublicRole === "viewer"
                ? t("public.confirm-enable-action")
                : t("public.disable")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
};
