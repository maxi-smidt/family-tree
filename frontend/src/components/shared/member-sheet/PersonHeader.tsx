import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  Check,
  ChevronLeft,
  CircleAlert,
  Ellipsis,
  Eye,
  GitFork,
  Link,
  MapPin,
  Network,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { useCanEditEvidence } from "@/components/shared/evidence/useCanEditEvidence";
import { MemberAvatar } from "@/components/shared/MemberAvatar";
import { memberFullName } from "@/components/shared/MemberChip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { useIsMobile } from "@/hooks/useMobile";
import { useMemberEvidence } from "@/hooks/useMemberEvidence";
import { useMemberLife } from "@/hooks/useMemberLife";
import { useMemberEditors } from "@/hooks/usePresenceStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { cn } from "@/lib/utils";
import type { Member } from "@/types/member";
import type { MemberSheetMode } from "@/utils/memberSheetState";
import type { SaveStatus } from "./EditMode";

/** Whether the typed changes are stored; nothing before the first one. */
function SaveState({ status }: { status: SaveStatus }) {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.member-sheet" });
  if (status === "idle") return null;
  return (
    <span
      role="status"
      className={cn(
        "flex shrink-0 items-center gap-1 text-xs",
        status === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {status === "saving" ? (
        <Spinner className="size-3.5" />
      ) : status === "saved" ? (
        <Check aria-hidden="true" className="size-3.5" />
      ) : (
        <CircleAlert aria-hidden="true" className="size-3.5" />
      )}
      {t(status === "error" ? "save-error" : status)}
    </span>
  );
}

interface PersonToolbarProps {
  member: Member;
  editing: boolean;
  canEdit: boolean;
  saveStatus: SaveStatus;
  /** On a phone: the name, once the header has scrolled out of view. */
  showName: boolean;
  onModeChange: (mode: MemberSheetMode) => void;
  onShowInTree?: () => void;
  onShowBranch?: () => void;
  onShowOnMap?: () => void;
  onDelete: () => void;
  onClose: () => void;
}

/** The panel's top bar: View/Edit with the save state, the menu and Close. */
export function PersonToolbar({
  member,
  editing,
  canEdit,
  saveStatus,
  showName,
  onModeChange,
  onShowInTree,
  onShowBranch,
  onShowOnMap,
  onDelete,
  onClose,
}: PersonToolbarProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.member-sheet" });
  const isMobile = useIsMobile();
  const workspaceName = useWorkspaceStore((s) => s.selectedTree?.name);
  const editors = useMemberEditors(member.id);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success(t("link-copied"));
    } catch {
      toast.error(t("link-copy-error"));
    }
  };

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(isMobile && "size-11")}
          aria-label={t("more")}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onShowInTree && (
          <DropdownMenuItem onSelect={onShowInTree}>
            <Network />
            {t("show-in-tree")}
          </DropdownMenuItem>
        )}
        {onShowBranch && (
          <DropdownMenuItem onSelect={onShowBranch}>
            <GitFork />
            {t("show-branch")}
          </DropdownMenuItem>
        )}
        {onShowOnMap && (
          <DropdownMenuItem onSelect={onShowOnMap}>
            <MapPin />
            {t("show-on-map")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => void copyLink()}>
          <Link />
          {t("copy-link")}
        </DropdownMenuItem>
        {canEdit && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              <Trash2 />
              {t("delete-person")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const presence = editors.length > 0 && (
    <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-warning">
      <Pencil aria-hidden="true" className="size-3 shrink-0" />
      <span className="truncate">
        {t("presence-editing", {
          name: editors.map((e) => e.displayName).join(", "),
        })}
      </span>
    </span>
  );

  if (isMobile) {
    return (
      <div className="flex items-center gap-1 px-1 py-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label={t("back")}
          onClick={onClose}
        >
          <ChevronLeft className="size-5" />
        </Button>
        <div className="flex min-w-0 flex-1 flex-col items-center">
          {/* The full name is the panel's title further down. */}
          <span
            aria-hidden="true"
            className={cn(
              "max-w-full truncate text-[15px] font-semibold transition-opacity",
              !showName && "h-0 opacity-0",
            )}
          >
            {memberFullName(member)}
          </span>
          {presence || (editing && <SaveState status={saveStatus} />)}
        </div>
        {canEdit && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={t(editing ? "mode-view" : "mode-edit")}
            onClick={() => onModeChange(editing ? "view" : "edit")}
          >
            {editing ? <Eye /> : <Pencil />}
          </Button>
        )}
        {menu}
      </div>
    );
  }

  return (
    <div className="flex min-h-13 items-center gap-2 border-b py-1.5 pr-2.5 pl-5">
      <div className="min-w-0 flex-1">
        {presence || (
          <span className="block truncate text-xs text-muted-foreground">
            {workspaceName}
          </span>
        )}
      </div>
      {editing && <SaveState status={saveStatus} />}
      {canEdit && (
        <div
          role="group"
          aria-label={t("mode")}
          className="flex shrink-0 gap-0.5 rounded-lg bg-muted p-0.5"
        >
          {(["view", "edit"] as const).map((mode) => {
            const active = (mode === "edit") === editing;
            const Icon = mode === "edit" ? Pencil : Eye;
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                className={cn(
                  "flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => !active && onModeChange(mode)}
              >
                <Icon aria-hidden="true" className="size-3.5" />
                {t(`mode-${mode}`)}
              </button>
            );
          })}
        </div>
      )}
      {menu}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t("close")}
        onClick={onClose}
      >
        <X />
      </Button>
    </div>
  );
}

/** Who the panel shows: portrait, name, life dates and birthplace. */
export function PersonIdentity({
  member,
  editing,
  photoSlotRef,
}: {
  member: Member;
  editing: boolean;
  /** The edit form puts the portrait it can change in here. */
  photoSlotRef?: Ref<HTMLDivElement>;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.member-sheet" });
  const { t: tCommon } = useTranslation(undefined, { keyPrefix: "common" });
  const life = useMemberLife(member);
  const sources = member.sourceWorkspaceNames?.length
    ? member.sourceWorkspaceNames
    : member.sourceWorkspaceName
      ? [member.sourceWorkspaceName]
      : [];
  const line = [life.dates, life.age].filter(Boolean).join(" · ");

  return (
    <div className="flex items-center gap-4 px-5 pt-4 pb-3">
      {photoSlotRef ? (
        <div ref={photoSlotRef} className="relative size-18 shrink-0" />
      ) : (
        <MemberAvatar member={member} size="lg" className="size-18 text-2xl" />
      )}
      <div className="min-w-0 flex-1">
        <SheetTitle className="text-xl leading-tight font-bold tracking-tight text-balance break-words">
          {member.academicTitle && (
            <span className="mr-1 text-sm font-semibold text-muted-foreground">
              {member.academicTitle}
            </span>
          )}{" "}
          {memberFullName(member)}
        </SheetTitle>
        <SheetDescription className="sr-only">
          {editing ? t("edit-description") : t("detail-description")}
        </SheetDescription>
        {line && (
          <p className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">
            {line}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {member.birthplace && (
            <Badge
              variant="muted"
              className="max-w-full"
              title={tCommon("life.born-place", { place: member.birthplace })}
            >
              <MapPin aria-hidden="true" />
              <span className="truncate">{member.birthplace}</span>
            </Badge>
          )}
          <Badge variant={life.deceased ? "muted" : "success"}>
            {tCommon(life.deceased ? "life.deceased" : "life.living")}
          </Badge>
          {member.gender && (
            <span className="sr-only">
              {tCommon(`gender.${member.gender}`)}
            </span>
          )}
          {sources.map((name) => (
            <Badge key={name} variant="outline" className="max-w-40">
              <span className="truncate">{name}</span>
            </Badge>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * How many of the person's key facts are backed by documents. For people who
 * can cite documents it leads to the ones that aren't.
 */
export function EvidenceMeter({
  member,
  onShowGaps,
}: {
  member: Member;
  onShowGaps: () => void;
}) {
  const { t: tEvidence } = useTranslation(undefined, {
    keyPrefix: "sheet.evidence",
  });
  const { enabled, facts, missing } = useMemberEvidence(member);
  const canCite = useCanEditEvidence();
  const covered = facts.length - missing.length;
  if (!enabled || facts.length === 0 || (covered === 0 && !canCite)) {
    return null;
  }

  const content: ReactNode = (
    <>
      <span>{tEvidence("coverage", { count: facts.length, covered })}</span>
      <span
        aria-hidden="true"
        className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-border"
      >
        <span
          className="block h-full rounded-full bg-primary"
          style={{ width: `${(covered / facts.length) * 100}%` }}
        />
      </span>
    </>
  );
  const className =
    "flex w-full items-center gap-2.5 rounded-lg bg-muted px-3 py-2 text-left text-xs";

  return (
    <div className="mx-5 mb-3">
      {canCite && missing.length > 0 ? (
        <button
          type="button"
          className={cn(
            className,
            "cursor-pointer transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          )}
          onClick={onShowGaps}
        >
          {content}
          <span className="font-semibold text-primary">
            {tEvidence("show-gaps")}
          </span>
        </button>
      ) : (
        <div className={className}>{content}</div>
      )}
    </div>
  );
}
