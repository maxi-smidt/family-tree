import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Loader2, Mars, Venus, VenusAndMars } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PartialDatePicker } from "@/components/ui/partial-date-picker";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { useGeocodeStore } from "@/hooks/useGeocodeStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import type { GeocodeCandidate } from "@/types/geocode";
import type { Member, MemberUpdate, Gender } from "@/types/member";
import { canEditArea } from "@/utils/accessLevels";
import type { ListColumnId } from "./columns";
import { PlaceInput } from "./PlaceInput";
import i18n from "@/i18n/i18n";

interface EditableCellProps {
  member: Member;
  columnId: ListColumnId;
  /** Only as wide as its text, for one part of a name. */
  fitText?: boolean;
  /** Saved, unchanged or cancelled: the cell shows its value again. */
  onDone: () => void;
}

/** The outline of the cell is the box, so the inputs bring none of their own. */
const BARE_INPUT =
  "h-5 data-[size=sm]:h-5 rounded-none border-0 bg-transparent py-0 pl-0 text-sm shadow-none focus-visible:ring-0 aria-invalid:text-destructive dark:bg-transparent";

const GENDER_ITEM =
  "rounded-none data-[spacing=0]:first:rounded-l-none data-[spacing=0]:last:rounded-r-none focus-visible:ring-1 focus-visible:ring-inset";

type CellCategory = "text" | "place" | "gender" | "date";

function getCellCategory(columnId: ListColumnId): CellCategory | null {
  switch (columnId) {
    case "firstName":
    case "lastName":
    case "maidenName":
      return "text";
    case "birthplace":
    case "hometown":
    case "cemetery":
      return "place";
    case "gender":
      return "gender";
    case "birth":
    case "death":
      return "date";
    default:
      return null;
  }
}

function getTextValue(member: Member, columnId: ListColumnId): string | null {
  switch (columnId) {
    case "firstName":
      return member.firstName;
    case "lastName":
      return member.lastName;
    case "maidenName":
      return member.maidenName ?? null;
    case "birthplace":
      return member.birthplace ?? null;
    case "hometown":
      return member.hometown ?? null;
    case "cemetery":
      return member.cemetery ?? null;
    default:
      return null;
  }
}

function isRequiredTextField(columnId: ListColumnId): boolean {
  return columnId === "firstName" || columnId === "lastName";
}

function buildChanges(
  columnId: ListColumnId,
  draft: string | null,
): MemberUpdate {
  switch (columnId) {
    case "firstName":
      return { firstName: draft ?? "" };
    case "lastName":
      return { lastName: draft ?? "" };
    case "maidenName":
      return { maidenName: draft || null };
    case "birthplace":
      return { birthplace: draft || null };
    case "hometown":
      return { hometown: draft || null };
    case "cemetery":
      return { cemetery: draft || null };
    case "birth":
      return { dateOfBirth: draft ?? "" };
    case "death":
      return { dateOfDeath: draft };
    default:
      return {};
  }
}

/** The input that takes a cell's place while it is being edited. */
export function EditableCell({
  member,
  columnId,
  fitText = false,
  onDone,
}: EditableCellProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  const { t: tCommon } = useTranslation(undefined, { keyPrefix: "common" });
  const { updateMemberPartial } = useMemberStore();

  const mapEnabled = useWorkspaceStore(
    (s) => !s.selectedTree?.restrictions?.includes("events"),
  );
  const canEditMap = useWorkspaceStore((s) =>
    canEditArea(s.selectedTree, "events"),
  );

  const [saving, setSaving] = useState(false);

  const category = getCellCategory(columnId);

  // ── TEXT state ──────────────────────────────────────────────────────────────
  const textOriginal = getTextValue(member, columnId);
  const [textDraft, setTextDraft] = useState<string>(textOriginal ?? "");

  // ── DATE state ──────────────────────────────────────────────────────────────
  const dateOriginal =
    columnId === "birth"
      ? member.date.birth || null
      : columnId === "death"
        ? (member.date.death ?? null)
        : null;
  const [dateDraft, setDateDraft] = useState<string | null>(dateOriginal);

  // ── GENDER state ─────────────────────────────────────────────────────────────
  const genderOriginal = member.gender;
  const [genderDraft, setGenderDraft] = useState(genderOriginal);

  const dateContainerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dateContainerRef.current?.querySelector("input")?.focus();
  }, []);

  if (!category) {
    // Non-editable column — render nothing special (parent shouldn't reach here)
    return null;
  }

  // ── Commit helper ────────────────────────────────────────────────────────────
  const commit = async (changes: MemberUpdate) => {
    setSaving(true);
    try {
      await updateMemberPartial(member.id, changes);
    } catch {
      toast.error(i18n.t("common.save-error"));
    }
    onDone();
  };

  // ── TEXT handlers ────────────────────────────────────────────────────────────
  const commitText = async () => {
    const trimmed = textDraft.trim();
    const originalStr = textOriginal ?? "";

    // Required field: never clear
    if (isRequiredTextField(columnId) && trimmed === "") {
      onDone();
      return;
    }

    // No-op: no change
    const newVal = isRequiredTextField(columnId) ? trimmed : textDraft || null;
    const compareNew = typeof newVal === "string" ? newVal : "";
    if (compareNew === originalStr) {
      onDone();
      return;
    }

    await commit(buildChanges(columnId, newVal));
  };

  // ── PLACE handlers ───────────────────────────────────────────────────────────
  const commitPlace = async (value: string, spot?: GeocodeCandidate) => {
    const place = value.trim();
    if (place === (textOriginal ?? "")) {
      onDone();
      return;
    }
    if (place && mapEnabled) {
      const { overrideLocation, resolveLocations } = useGeocodeStore.getState();
      // Looked up right away, so that the place is on the map from now on. The
      // name is saved either way, and the store reports what goes wrong.
      if (spot && canEditMap)
        overrideLocation(place, spot.lat, spot.lon, spot.display_name).catch(
          console.error,
        );
      else void resolveLocations([place]);
    }
    await commit(buildChanges(columnId, place || null));
  };

  // ── DATE handlers ────────────────────────────────────────────────────────────
  const commitDate = async () => {
    // Required birth date: never clear
    if (columnId === "birth" && !dateDraft) {
      onDone();
      return;
    }

    // No-op check
    const original = dateOriginal ?? null;
    const current = dateDraft ?? null;
    if (current === original) {
      onDone();
      return;
    }

    await commit(buildChanges(columnId, dateDraft));
  };

  const handleDateContainerBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    // Only commit if focus is truly leaving this container (handles portaled popovers)
    if (
      dateContainerRef.current &&
      e.relatedTarget instanceof Node &&
      dateContainerRef.current.contains(e.relatedTarget)
    ) {
      return;
    }
    // Also ignore if relatedTarget is in a portal (not inside our container but part of the picker)
    if (e.relatedTarget instanceof Element) {
      const closest = e.relatedTarget.closest(
        "[data-radix-popper-content-wrapper]",
      );
      if (closest) return;
    }
    void commitDate();
  };

  // ── GENDER handlers ──────────────────────────────────────────────────────────
  const commitGender = async (val: string) => {
    const newGender = val as Gender;
    setGenderDraft(newGender);
    if (newGender === genderOriginal) {
      onDone();
      return;
    }
    await commit({ gender: newGender });
  };

  // ── Saving spinner ───────────────────────────────────────────────────────────
  if (saving) {
    return (
      <span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
        <Loader2 className="h-3 w-3 animate-spin" />
        {t("inline-edit.saving")}
      </span>
    );
  }

  // ── TEXT render ──────────────────────────────────────────────────────────────
  if (category === "text") {
    return (
      <Input
        size="sm"
        autoFocus
        className={cn(
          BARE_INPUT,
          "pr-0",
          fitText && "field-sizing-content w-auto max-w-full min-w-4",
        )}
        value={textDraft}
        onChange={(e) => setTextDraft(e.target.value)}
        onBlur={() => void commitText()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void commitText();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onDone();
          }
        }}
      />
    );
  }

  // ── PLACE render ─────────────────────────────────────────────────────────────
  if (category === "place") {
    return (
      <PlaceInput
        className={cn(BARE_INPUT, "pr-0")}
        value={textDraft}
        onChange={setTextDraft}
        onCommit={(value, spot) => void commitPlace(value, spot)}
        onCancel={onDone}
      />
    );
  }

  // ── GENDER render ────────────────────────────────────────────────────────────
  if (category === "gender") {
    return (
      <ToggleGroup
        type="single"
        size="sm"
        value={genderDraft ?? ""}
        onValueChange={(val) => {
          if (val) {
            void commitGender(val);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onDone();
          }
        }}
        onBlur={(e) => {
          if (
            e.currentTarget &&
            e.relatedTarget instanceof Node &&
            e.currentTarget.contains(e.relatedTarget)
          ) {
            return;
          }
          onDone();
        }}
        className="-my-1.5 justify-start"
        aria-label={t("inline-edit.gender-aria")}
      >
        <ToggleGroupItem
          className={GENDER_ITEM}
          value="m"
          aria-label={tCommon("gender.m")}
          autoFocus={genderOriginal !== "f" && genderOriginal !== "o"}
        >
          <Mars />
        </ToggleGroupItem>
        <ToggleGroupItem
          className={GENDER_ITEM}
          value="f"
          aria-label={tCommon("gender.f")}
          autoFocus={genderOriginal === "f"}
        >
          <Venus />
        </ToggleGroupItem>
        <ToggleGroupItem
          className={GENDER_ITEM}
          value="o"
          aria-label={tCommon("gender.o")}
          autoFocus={genderOriginal === "o"}
        >
          <VenusAndMars />
        </ToggleGroupItem>
      </ToggleGroup>
    );
  }

  // ── DATE render ──────────────────────────────────────────────────────────────
  return (
    <div
      ref={dateContainerRef}
      onBlur={handleDateContainerBlur}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void commitDate();
        } else if (e.key === "Escape") {
          e.preventDefault();
          onDone();
        }
      }}
    >
      <PartialDatePicker
        size="sm"
        className={BARE_INPUT}
        value={dateDraft}
        onChange={(val) => setDateDraft(val)}
      />
    </div>
  );
}
