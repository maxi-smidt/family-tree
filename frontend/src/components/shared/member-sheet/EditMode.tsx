import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { canEditArea } from "@/utils/accessLevels";
import { LocationInput } from "@/components/shared/LocationInput";
import { ApiError } from "@/services/api";
import { getQuotaBucket, quotaToastKey } from "@/lib/quotaError";
import { MarkdownEditor } from "@/components/shared/member-sheet/MarkdownEditor";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import {
  ChangeEvent,
  FormEvent,
  Fragment,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Images,
  Mars,
  Plus,
  Trash2,
  Upload,
  Venus,
  VenusAndMars,
} from "lucide-react";
import { createPortal } from "react-dom";
import { MemberAvatar } from "@/components/shared/MemberAvatar";
import { MemberFamily } from "./MemberFamily";
import { PanelSection } from "./PanelSection";
import { PersonBiography } from "./PersonFacts";
import { Gender, Member } from "@/types/member";
import { GalleryImage } from "@/types/gallery";
import { ImageCropDialog } from "@/components/shared/member-sheet/dialog/ImageCropDialog";
import { GalleryPickerDialog } from "@/components/shared/member-sheet/dialog/GalleryPickerDialog";
import { fetchMediaObjectUrl } from "@/hooks/useMediaUrl";
import { toast } from "sonner";
import debounce from "lodash.debounce";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PartialDatePicker } from "@/components/ui/partial-date-picker";
import { useTranslation } from "react-i18next";
import { comparePartialDates } from "@/utils/dateUtils";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import { FieldEvidence } from "@/components/shared/evidence/FieldEvidence";
import { EvidenceChangeWarning } from "@/components/shared/evidence/EvidenceChangeWarning";
import { useLoadCitations } from "@/hooks/useCitationStore";
import { CitableField } from "@/types/citation";
import { citableFieldValue, withCitableFieldValue } from "@/utils/citations";
import {
  copyMemberFields,
  diffMember,
  MemberDraft,
  MemberEditKey,
  rebaseDraft,
  settleDraft,
} from "@/utils/memberEdit";

/** Name fields most people don't have, in the order they are shown. */
const OPTIONAL_NAMES = [
  "academicTitle",
  "middleNames",
  "baptismalName",
  "maidenName",
] as const;
type OptionalName = (typeof OPTIONAL_NAMES)[number];
const OPTIONAL_NAME_LABEL = {
  academicTitle: "academic-title-field",
  middleNames: "middle-names-field",
  baptismalName: "baptismal-name-field",
  maidenName: "maiden-field",
} as const satisfies Record<OptionalName, string>;

export type SaveStatus = "idle" | "saving" | "saved" | "error";

/** Names the submit button that keeps the form open for one more person. */
export const SUBMIT_INTENT = "intent";
export const ADD_ANOTHER = "add-another";

type Props = {
  member: Member;
  isNew?: boolean;
  onSaved?: (
    data: Member,
    options: { addAnother: boolean },
  ) => Promise<void> | void;
  formId?: string;
  onDirtyChange?: (dirty: boolean) => void;
  onSaveStatusChange?: (status: SaveStatus) => void;
  onAutosaveFlush?: (flush: () => Promise<void>) => void;
  /** Where the panel's header wants the portrait of someone in the tree. */
  photoSlot?: HTMLElement | null;
  /** Open a relative in the panel. */
  onOpenMember?: (memberId: string) => void;
  /**
   * Whether the details that lists omit (notes, adopted) are loaded. Until
   * then their values are unknown and can't be edited.
   */
  detailReady?: boolean;
};

/** One group of fields, in the order the view mode shows them. */
const FormCard = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <PanelSection title={title}>
    <div className="flex flex-col gap-3.5 rounded-xl border bg-card p-3.5">
      {children}
    </div>
  </PanelSection>
);

export const EditMode = ({
  member,
  formId = "edit-member-form",
  isNew = false,
  onSaved,
  onDirtyChange,
  onSaveStatusChange,
  onAutosaveFlush,
  photoSlot,
  onOpenMember,
  detailReady = true,
}: Props) => {
  const { t } = useTranslation(undefined, {
    keyPrefix: "sheet.edit-mode",
  });
  const fieldId = (name: string) => `${formId}-${name}`;
  const { updateMemberPartial, members } = useMemberStore();
  const { galleryImages } = useGalleryStore();
  const selectedTree = useWorkspaceStore((s) => s.selectedTree);
  const restrictions = selectedTree?.restrictions;
  const currentTreeId = useWorkspaceStore((s) => s.selectedTree?.id);
  // Portraits belong to the Photos area (#1101).
  const canEditPhotos = useWorkspaceStore((s) =>
    canEditArea(s.selectedTree, "gallery"),
  );
  const eventsEnabled = !restrictions?.includes("events");
  const documentsEnabled = !restrictions?.includes("sources");
  const galleryEnabled = !restrictions?.includes("gallery");
  // The map follows events, and the notes follow stories (#1101).
  const mapEnabled = eventsEnabled;
  const biographyEnabled = canEditArea(selectedTree, "stories");

  // The ref is the source of truth: a save that settles between two renders,
  // or after unmount, must still see the latest text and baseline.
  const [draft, setDraft] = useState<MemberDraft>({
    data: member,
    baseline: member,
  });
  const draftRef = useRef(draft);
  const updateDraft = useCallback((change: (d: MemberDraft) => MemberDraft) => {
    draftRef.current = change(draftRef.current);
    setDraft(draftRef.current);
  }, []);
  const setFormData = useCallback(
    (change: (data: Member) => Member) =>
      updateDraft((d) => ({ ...d, data: change(d.data) })),
    [updateDraft],
  );
  const formData = draft.data;
  // The values evidence was cited for: the member as editing started.
  const [evidenceBaseline, setEvidenceBaseline] = useState<Member>(member);
  const showEvidence = documentsEnabled && !isNew;
  useLoadCitations(showEvidence);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [galleryPickerOpen, setGalleryPickerOpen] = useState(false);
  const [errors, setErrors] = useState<{
    firstName?: string;
    lastName?: string;
  }>({});
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [moreDetailsOpen, setMoreDetailsOpen] = useState(false);
  // Rarely used name fields stay behind a button until they are filled. Once
  // shown they stay, so clearing one doesn't pull it from under the cursor.
  const [shownNames, setShownNames] = useState<Set<OptionalName>>(
    () => new Set(OPTIONAL_NAMES.filter((name) => member[name])),
  );
  // Also shows a name somebody else just filled in.
  useEffect(() => {
    const filled = OPTIONAL_NAMES.filter((name) => formData[name]);
    setShownNames((shown) =>
      filled.every((name) => shown.has(name))
        ? shown
        : new Set([...shown, ...filled]),
    );
  }, [formData]);
  const isDirty = useMemo(
    () => Object.keys(diffMember(draft.data, draft.baseline)).length > 0,
    [draft],
  );
  // These identifiers are deliberately captured for the editor's lifetime.
  // A delayed save must never resolve the currently active tree after a switch.
  const editorTreeIdRef = useRef(currentTreeId);
  const editorMemberIdRef = useRef(member.id);
  const lastMemberRef = useRef(member);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const newMemberCreatedRef = useRef(false);
  const latestSaveRevisionRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const firstNameRef = useRef<HTMLInputElement>(null);
  const lastNameRef = useRef<HTMLInputElement>(null);
  const lastDuplicateSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    newMemberCreatedRef.current = false;
    lastMemberRef.current = member;
    updateDraft(() => ({ data: member, baseline: member }));
    setEvidenceBaseline(member);
    setErrors({});
    // Autosave (for existing members) persists in place and updates the
    // `member` prop identity without the user switching members — only reset
    // the form when a genuinely different member is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member.id]);

  // "Save and add another" swaps in an empty form while the sheet stays open.
  useEffect(() => {
    if (isNew) firstNameRef.current?.focus();
  }, [isNew]);

  useEffect(() => {
    onSaveStatusChange?.(saveStatus);
  }, [saveStatus, onSaveStatusChange]);

  // Follow the store while the form is open: details that finished loading,
  // an undo, someone else's edit. Fields being edited keep their text.
  useEffect(() => {
    const previous = lastMemberRef.current;
    lastMemberRef.current = member;
    if (isNew || previous === member || previous.id !== member.id) return;
    const { draft: next, adopted } = rebaseDraft(
      draftRef.current,
      previous,
      member,
    );
    updateDraft(() => next);
    if (adopted.length > 0) {
      setEvidenceBaseline((baseline) =>
        copyMemberFields(baseline, member, adopted),
      );
    }
  }, [member, isNew, updateDraft]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const linkedGalleryImages = useMemo(
    () =>
      galleryImages.filter((image) =>
        image.linkedMemberIds.includes(member.id),
      ),
    [galleryImages, member.id],
  );

  const handleChange = (field: keyof Member, value: unknown) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  function handleSelectImage() {
    fileInputRef.current?.click();
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      setSelectedImage(event.target?.result as string);
    };
    reader.onerror = () => toast.error(t("toast-error-file"));
    reader.readAsDataURL(file);
  }

  // Only gallery-sourced crop inputs are blob: URLs (the file-upload path
  // reads a data: URL instead) — revoke those, and only those, once the crop
  // dialog no longer needs them.
  const releaseSelectedImage = (image: string | null) => {
    if (image?.startsWith("blob:")) URL.revokeObjectURL(image);
  };

  const handleSelectGalleryImage = async (image: GalleryImage) => {
    try {
      const objectUrl = await fetchMediaObjectUrl(image.imageData);
      setSelectedImage(objectUrl);
    } catch {
      toast.error(t("toast-error-file"));
    }
  };

  const handlePickGalleryImage = (image: GalleryImage) => {
    setGalleryPickerOpen(false);
    void handleSelectGalleryImage(image);
  };

  const onConfirm = (imageData: string) => {
    handleChange("imageData", imageData);
    releaseSelectedImage(selectedImage);
    setSelectedImage(null);
  };

  const onCancelCrop = () => {
    releaseSelectedImage(selectedImage);
    setSelectedImage(null);
  };

  const handleDateChange = (
    field: "birth" | "death",
    dateString: string | null,
  ) => {
    if (field === "death" && dateString && formData.date.birth) {
      if (comparePartialDates(dateString, formData.date.birth) < 0) {
        toast.error(t("toast-error-death"));
        return;
      }
    }

    if (field === "birth" && dateString && formData.date.death) {
      if (comparePartialDates(formData.date.death, dateString) < 0) {
        toast.error(t("toast-error-birth"));
        return;
      }
    }

    setFormData((prev) => ({
      ...prev,
      deceased: field === "death" && dateString ? true : prev.deceased,
      date: {
        ...prev.date,
        [field]: dateString,
      },
    }));
  };

  // Pressing the selected gender again leaves it unset.
  const handleGenderChange = (value: string) =>
    handleChange("gender", (value || null) as Gender | null);

  const persistSnapshot = useCallback(
    async (
      revision: number,
      opts?: { autosave?: boolean; addAnother?: boolean },
    ): Promise<boolean> => {
      // Read when the save runs, not when it was queued: an earlier save may
      // have settled meanwhile, or someone else's edit arrived.
      const sent = draftRef.current;
      const snapshot = sent.data;
      const isCurrent = () => revision === latestSaveRevisionRef.current;
      const nextErrors: { firstName?: string; lastName?: string } = {};
      if (!snapshot.firstName.trim())
        nextErrors.firstName = t("error-firstname-required");
      if (!snapshot.lastName.trim())
        nextErrors.lastName = t("error-lastname-required");
      if (isCurrent()) setErrors(nextErrors);
      if (Object.keys(nextErrors).length > 0) {
        if (opts?.autosave && isCurrent()) {
          setSaveStatus("idle");
        } else if (!opts?.autosave && isCurrent()) {
          (nextErrors.firstName ? firstNameRef : lastNameRef).current?.focus();
        }
        return false;
      }

      // Same-named people are only treated as duplicates once a birth date has
      // been entered; without one we allow namesakes to be created freely.
      const duplicate = snapshot.date.birth
        ? members.find(
            (m) =>
              m.id !== member.id &&
              m.firstName === snapshot.firstName &&
              (m.middleNames || "") === (snapshot.middleNames || "") &&
              (m.baptismalName || "") === (snapshot.baptismalName || "") &&
              m.lastName === snapshot.lastName &&
              m.gender === snapshot.gender &&
              m.date.birth === snapshot.date.birth &&
              m.date.death === snapshot.date.death,
          )
        : undefined;

      if (duplicate) {
        const signature = [
          snapshot.firstName,
          snapshot.middleNames || "",
          snapshot.baptismalName || "",
          snapshot.lastName,
          snapshot.gender,
          snapshot.date.birth,
          snapshot.date.death || "",
        ].join("|");
        if (isCurrent() && lastDuplicateSignatureRef.current !== signature) {
          toast.error(t("toast-error-duplicate"));
          lastDuplicateSignatureRef.current = signature;
        }
        if (isCurrent()) setSaveStatus("error");
        return false;
      }
      if (isCurrent()) lastDuplicateSignatureRef.current = null;

      setSaveStatus("saving");
      try {
        if (isNew) {
          if (!newMemberCreatedRef.current) {
            await onSaved?.(snapshot, {
              addAnother: opts?.addAnother ?? false,
            });
            newMemberCreatedRef.current = true;
          }
          return true;
        }
        const workspaceId = editorTreeIdRef.current;
        if (!workspaceId) return false;
        const changes = diffMember(snapshot, sent.baseline);
        const changedKeys = Object.keys(changes) as MemberEditKey[];
        if (changedKeys.length > 0) {
          const saved = await updateMemberPartial(
            editorMemberIdRef.current,
            changes,
            workspaceId,
          );
          // Settle the baseline on what was actually persisted — text typed
          // during the save stays (correctly) dirty.
          updateDraft((current) =>
            settleDraft(current, sent, changedKeys, saved?.imageData),
          );
        }
        if (!opts?.autosave && isCurrent()) {
          toast.success(t("toast-success"));
        }
        // Serialization prevents reordered writes; this guard also prevents an
        // older response from replacing the status of a newer queued revision.
        if (isCurrent()) setSaveStatus("saved");
        if (!opts?.autosave && isCurrent()) {
          onSaved?.(snapshot, { addAnother: false });
        }
        return true;
      } catch (err: unknown) {
        if (!isCurrent()) return false;
        if (err instanceof ApiError && err.status === 413) {
          const bucket = getQuotaBucket(err.message);
          if (bucket) {
            toast.error(t(quotaToastKey(bucket)));
          } else {
            toast.error(t("toast-error-image-too-large"));
          }
        } else if (err instanceof ApiError && err.status === 400) {
          toast.error(t("toast-error-image-unsupported"));
        } else {
          toast.error(t("toast-error-save"));
        }
        setSaveStatus("error");
        return false;
      }
    },
    [members, isNew, member.id, onSaved, t, updateDraft, updateMemberPartial],
  );

  // Saves are serialized through one chain.  The debounce below coalesces
  // rapid form changes into one queued save, and every response carries a
  // revision so a late result cannot overwrite newer editor state.
  const save = useCallback(
    (opts?: { autosave?: boolean; addAnother?: boolean }): Promise<boolean> => {
      const revision = ++latestSaveRevisionRef.current;
      const task = saveChainRef.current.then(() =>
        persistSnapshot(revision, opts),
      );
      saveChainRef.current = task.then(
        () => undefined,
        () => undefined,
      );
      return task;
    },
    [persistSnapshot],
  );

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    const { submitter } = e.nativeEvent as SubmitEvent;
    void save({
      addAnother:
        submitter instanceof HTMLButtonElement &&
        submitter.name === SUBMIT_INTENT &&
        submitter.value === ADD_ANOTHER,
    });
  };

  // Keep a stable debounced trigger that always calls the freshest `save`
  // (via a ref) so the debounce doesn't need to be recreated on every
  // keystroke, which would otherwise reset its timer.
  const saveRef = useRef(save);
  saveRef.current = save;
  const autosave = useMemo(
    () =>
      debounce(() => {
        return saveRef.current({ autosave: true });
      }, 800),
    [],
  );

  const flushAutosave = useCallback(async () => {
    const { data, baseline } = draftRef.current;
    if (Object.keys(diffMember(data, baseline)).length > 0) {
      await autosave.flush();
    }
    await saveChainRef.current;
  }, [autosave]);

  useEffect(() => {
    onAutosaveFlush?.(flushAutosave);
    return () => onAutosaveFlush?.(async () => {});
  }, [flushAutosave, onAutosaveFlush]);

  // Existing members autosave; new members are purely client-side until an
  // explicit "Save", so autosave never applies to them.
  useEffect(() => {
    if (isNew) return;
    if (isDirty) {
      setSaveStatus("saving");
      autosave();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData, isDirty, isNew, autosave]);

  // Flush a pending autosave on unmount (sheet closing, switching members)
  // so an in-progress debounce never silently loses the last edit.
  useEffect(() => {
    if (isNew) return;
    return () => {
      // React unmount cannot await cleanup.  The request still targets the
      // captured tree/member pair, so a tree switch cannot misdirect it.
      void flushAutosave();
    };
  }, [flushAutosave, isNew]);

  // Only new members need the global unsaved-changes navigation guard —
  // existing members autosave and flush any pending change on unmount, so
  // there's never an unsaved change to interrupt navigation for.
  useUnsavedGuard(
    `member-edit-${formId}`,
    isNew && isDirty,
    useCallback(() => save(), [save]),
  );

  const showName = (name: OptionalName) => {
    setShownNames((shown) => new Set(shown).add(name));
    requestAnimationFrame(() =>
      document.getElementById(fieldId(name))?.focus(),
    );
  };

  /** A field's label, with the documents cited for the field next to it. */
  const label = (text: string, htmlFor?: string, field?: CitableField) => (
    <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <FieldLabel
        htmlFor={htmlFor && fieldId(htmlFor)}
        className="text-[13px] font-medium text-muted-foreground"
      >
        {text}
      </FieldLabel>
      {field && showEvidence && (
        <FieldEvidence member={member} fields={[field]} />
      )}
    </div>
  );

  /** Ask what to do with a field's evidence once its value changes. */
  const evidenceWarning = (field: CitableField) =>
    showEvidence ? (
      <EvidenceChangeWarning
        memberId={member.id}
        field={field}
        baseline={citableFieldValue(evidenceBaseline, field)}
        value={citableFieldValue(formData, field)}
        onUndo={() =>
          setFormData((prev) =>
            withCitableFieldValue(
              prev,
              field,
              citableFieldValue(evidenceBaseline, field),
            ),
          )
        }
      />
    ) : null;

  const showGalleryPicker =
    !isNew && galleryEnabled && linkedGalleryImages.length > 0;

  // Each input exists once; a new person and an existing one arrange them
  // differently below.
  const academicTitleField = (
    <Field>
      {label(t("academic-title-field"), "academicTitle")}
      <Input
        size="sm"
        id={fieldId("academicTitle")}
        value={formData.academicTitle || ""}
        className="shadow-none"
        placeholder={t("academic-title-placeholder")}
        onChange={(e) => handleChange("academicTitle", e.target.value)}
      />
    </Field>
  );
  const genderField = (
    <Field>
      {label(t("gender-field"))}
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={formData.gender ?? ""}
        onValueChange={(val) => handleGenderChange(val)}
        className="justify-start"
      >
        <ToggleGroupItem value="m" aria-label={t("gender-male")}>
          <Mars />
        </ToggleGroupItem>
        <ToggleGroupItem value="f" aria-label={t("gender-female")}>
          <Venus />
        </ToggleGroupItem>
        <ToggleGroupItem value="o" aria-label={t("gender-other")}>
          <VenusAndMars />
        </ToggleGroupItem>
      </ToggleGroup>
    </Field>
  );
  const firstNameField = (
    <Field data-invalid={!!errors.firstName}>
      {label(t("firstname-field"), "firstName", "first_name")}
      <Input
        size="sm"
        ref={firstNameRef}
        id={fieldId("firstName")}
        required
        aria-required="true"
        aria-invalid={!!errors.firstName}
        aria-describedby={
          errors.firstName ? fieldId("firstName-error") : undefined
        }
        value={formData.firstName}
        className="shadow-none"
        placeholder={t("firstname-placeholder")}
        onChange={(e) => {
          handleChange("firstName", e.target.value);
          if (errors.firstName)
            setErrors((p) => ({ ...p, firstName: undefined }));
        }}
      />
      {evidenceWarning("first_name")}
      <FieldError id={fieldId("firstName-error")}>
        {errors.firstName}
      </FieldError>
    </Field>
  );
  const lastNameField = (
    <Field data-invalid={!!errors.lastName}>
      {label(t("lastname-field"), "lastName", "last_name")}
      <Input
        size="sm"
        ref={lastNameRef}
        id={fieldId("lastName")}
        required
        aria-required="true"
        aria-invalid={!!errors.lastName}
        aria-describedby={
          errors.lastName ? fieldId("lastName-error") : undefined
        }
        value={formData.lastName}
        className="shadow-none"
        placeholder={t("lastname-field")}
        onChange={(e) => {
          handleChange("lastName", e.target.value);
          if (errors.lastName)
            setErrors((p) => ({ ...p, lastName: undefined }));
        }}
      />
      {evidenceWarning("last_name")}
      <FieldError id={fieldId("lastName-error")}>{errors.lastName}</FieldError>
    </Field>
  );
  const middleNamesField = (
    <Field>
      {label(t("middle-names-field"), "middleNames", "middle_names")}
      <Input
        size="sm"
        id={fieldId("middleNames")}
        value={formData.middleNames || ""}
        className="shadow-none"
        placeholder={t("middle-names-field")}
        onChange={(e) => handleChange("middleNames", e.target.value)}
      />
      {evidenceWarning("middle_names")}
    </Field>
  );
  const maidenNameField = (
    <Field>
      {label(t("maiden-field"), "maidenName", "maiden_name")}
      <Input
        size="sm"
        id={fieldId("maidenName")}
        value={formData.maidenName || ""}
        className="shadow-none"
        placeholder={t("lastname-field")}
        onChange={(e) => handleChange("maidenName", e.target.value)}
      />
      {evidenceWarning("maiden_name")}
    </Field>
  );
  const baptismalNameField = (
    <Field>
      {label(t("baptismal-name-field"), "baptismalName", "baptismal_name")}
      <Input
        size="sm"
        id={fieldId("baptismalName")}
        value={formData.baptismalName || ""}
        className="shadow-none"
        placeholder={t("baptismal-name-field")}
        onChange={(e) => handleChange("baptismalName", e.target.value)}
      />
      {evidenceWarning("baptismal_name")}
    </Field>
  );
  const birthDateField = (
    <Field>
      {label(t("born-field"), undefined, "date_of_birth")}
      <PartialDatePicker
        size="sm"
        className="shadow-none border-input"
        value={formData.date.birth}
        onChange={(date) => handleDateChange("birth", date)}
        placeholder={t("date-placeholder")}
      />
      {evidenceWarning("date_of_birth")}
    </Field>
  );
  const birthplaceField = (
    <Field>
      {label(t("birthplace-field"), "birthplace", "birthplace")}
      <LocationInput
        id={fieldId("birthplace")}
        value={formData.birthplace}
        size="sm"
        placeholder={t("location-placeholder")}
        geocodeEnabled={mapEnabled}
        onChange={(value) => handleChange("birthplace", value)}
      />
      {evidenceWarning("birthplace")}
    </Field>
  );
  const deceasedField = (
    <Field>
      <div className="flex items-center justify-between">
        {label(t("deceased-field"), "deceased")}
        <Switch
          id={fieldId("deceased")}
          checked={formData.deceased}
          onCheckedChange={(checked) => {
            setFormData((prev) => ({
              ...prev,
              deceased: checked,
              date: {
                ...prev.date,
                death: checked ? prev.date.death : null,
              },
            }));
          }}
        />
      </div>
    </Field>
  );
  const deathDateField = (
    <Field>
      {label(t("death-field"), undefined, "date_of_death")}
      <PartialDatePicker
        size="sm"
        className="shadow-none border-input"
        value={formData.date.death}
        onChange={(date) => handleDateChange("death", date)}
        placeholder={t("date-placeholder")}
      />
      {evidenceWarning("date_of_death")}
    </Field>
  );
  const cemeteryField = mapEnabled && (
    <Field>
      {label(t("cemetery-field"), "cemetery")}
      <LocationInput
        id={fieldId("cemetery")}
        value={formData.cemetery}
        size="sm"
        placeholder={t("location-placeholder")}
        onChange={(value) => handleChange("cemetery", value)}
      />
    </Field>
  );
  const adoptedField = (
    <Field>
      <div className="flex items-center justify-between">
        {label(t("adopted-field"), "adopted")}
        <Switch
          id={fieldId("adopted")}
          checked={formData.adopted}
          disabled={!detailReady}
          onCheckedChange={(checked) => handleChange("adopted", checked)}
        />
      </div>
    </Field>
  );
  const hometownField = mapEnabled && (
    <Field>
      {label(t("hometown-field"), "hometown")}
      <LocationInput
        id={fieldId("hometown")}
        value={formData.hometown}
        size="sm"
        placeholder={t("location-placeholder")}
        onChange={(value) => handleChange("hometown", value)}
      />
    </Field>
  );
  const placesLivedField = mapEnabled && (
    <Field>
      <div className="flex items-center justify-between">
        {label(t("places-lived-field"))}
        <button
          type="button"
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
          onClick={() =>
            handleChange("placesLived", [
              ...formData.placesLived,
              { location: "", from: null, to: null },
            ])
          }
        >
          <Plus className="size-3" />
          {t("places-lived-add")}
        </button>
      </div>
      <div className="flex flex-col gap-2">
        {formData.placesLived.map((place, idx) => (
          <div key={idx} className="flex flex-col gap-1 border rounded-md p-2">
            <LocationInput
              value={place.location}
              size="sm"
              placeholder={t("location-placeholder")}
              onChange={(value) => {
                const next = formData.placesLived.map((p, i) =>
                  i === idx ? { ...p, location: value } : p,
                );
                handleChange("placesLived", next);
              }}
              trailing={
                <button
                  type="button"
                  aria-label={t("places-lived-remove")}
                  className="text-muted-foreground hover:text-destructive transition-colors"
                  onClick={() => {
                    handleChange(
                      "placesLived",
                      formData.placesLived.filter((_, i) => i !== idx),
                    );
                  }}
                >
                  <Trash2 className="size-3.5" />
                </button>
              }
            />
            <div className="flex gap-1">
              <Input
                size="sm"
                value={place.from || ""}
                className="shadow-none"
                placeholder={t("places-lived-from")}
                onChange={(e) => {
                  const next = formData.placesLived.map((p, i) =>
                    i === idx ? { ...p, from: e.target.value || null } : p,
                  );
                  handleChange("placesLived", next);
                }}
              />
              <Input
                size="sm"
                value={place.to || ""}
                className="shadow-none"
                placeholder={t("places-lived-to")}
                onChange={(e) => {
                  const next = formData.placesLived.map((p, i) =>
                    i === idx ? { ...p, to: e.target.value || null } : p,
                  );
                  handleChange("placesLived", next);
                }}
              />
            </div>
          </div>
        ))}
        {formData.placesLived.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {t("places-lived-empty")}
          </p>
        )}
      </div>
    </Field>
  );
  const notesField = biographyEnabled && (
    <Field>
      <div className={isNew ? undefined : "sr-only"}>
        {label(t("notes-field"), "additionalData")}
      </div>
      {detailReady ? (
        <MarkdownEditor
          id={fieldId("additionalData")}
          value={formData.additionalData || ""}
          placeholder={t("notes-placeholder")}
          onChange={(value) => handleChange("additionalData", value)}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("notes-unavailable")}
        </p>
      )}
    </Field>
  );
  const portrait = (
    <>
      <MemberAvatar member={formData} size="lg" className="size-18 text-2xl" />
      {canEditPhotos && (
        <span className="absolute -right-1 -bottom-1 grid size-7 place-items-center rounded-full border-2 border-background bg-foreground text-background">
          <Camera aria-hidden="true" className="size-3.5" />
        </span>
      )}
    </>
  );
  const portraitButton = (onClick?: () => void) => (
    <button
      type="button"
      aria-label={t("avatar-change")}
      className="relative cursor-pointer rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
      onClick={onClick}
    >
      {portrait}
    </button>
  );
  const photoField = !canEditPhotos ? (
    portrait
  ) : showGalleryPicker ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{portraitButton()}</DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onClick={handleSelectImage}>
          <Upload className="size-4" />
          {t("avatar-menu-upload")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setGalleryPickerOpen(true)}>
          <Images className="size-4" />
          {t("avatar-menu-choose-gallery")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : (
    portraitButton(handleSelectImage)
  );
  const optionalNames: Record<OptionalName, ReactNode> = {
    academicTitle: academicTitleField,
    middleNames: middleNamesField,
    baptismalName: baptismalNameField,
    maidenName: maidenNameField,
  };
  const hiddenNames = OPTIONAL_NAMES.filter((name) => !shownNames.has(name));

  return (
    <form
      id={formId}
      data-save-shortcut
      onSubmit={handleSave}
      className="flex flex-col"
    >
      <div className="nodrag">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
        <ImageCropDialog
          isOpen={!!selectedImage}
          imageData={selectedImage}
          onConfirm={onConfirm}
          onCancel={onCancelCrop}
        />
        <GalleryPickerDialog
          isOpen={galleryPickerOpen}
          images={linkedGalleryImages}
          onSelect={handlePickGalleryImage}
          onClose={() => setGalleryPickerOpen(false)}
        />

        {isNew ? (
          <FieldGroup className="gap-4 pt-4">
            <div className="grid grid-cols-2 gap-3">
              {firstNameField}
              {lastNameField}
            </div>
            {genderField}
            <div className="grid grid-cols-2 gap-3">
              {birthDateField}
              {deathDateField}
            </div>
            {deceasedField}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-fit text-muted-foreground"
              aria-expanded={moreDetailsOpen}
              onClick={() => setMoreDetailsOpen((open) => !open)}
            >
              {moreDetailsOpen ? <ChevronUp /> : <ChevronDown />}
              {t("more-details")}
            </Button>
            {moreDetailsOpen && (
              <>
                <div className="mx-auto w-fit">{photoField}</div>
                {academicTitleField}
                <div className="grid grid-cols-2 gap-3">
                  {middleNamesField}
                  {maidenNameField}
                </div>
                {baptismalNameField}
                {birthplaceField}
                {formData.deceased && cemeteryField}
                {adoptedField}
                {hometownField}
                {placesLivedField}
                {notesField}
              </>
            )}
          </FieldGroup>
        ) : (
          <div className="flex flex-col gap-6">
            {photoSlot && createPortal(photoField, photoSlot)}
            <FormCard title={t("section-name")}>
              <div className="grid gap-3.5 sm:grid-cols-2">
                {firstNameField}
                {lastNameField}
                {OPTIONAL_NAMES.map(
                  (name) =>
                    shownNames.has(name) && (
                      <Fragment key={name}>{optionalNames[name]}</Fragment>
                    ),
                )}
              </div>
              {hiddenNames.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {hiddenNames.map((name) => (
                    <Button
                      key={name}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 rounded-full border-dashed text-xs text-muted-foreground shadow-none"
                      onClick={() => showName(name)}
                    >
                      <Plus className="size-3" />
                      {t(OPTIONAL_NAME_LABEL[name])}
                    </Button>
                  ))}
                </div>
              )}
              {genderField}
            </FormCard>
            <FormCard title={t("section-birth")}>
              <div className="grid gap-3.5 sm:grid-cols-2">
                {birthDateField}
                {birthplaceField}
              </div>
              {adoptedField}
            </FormCard>
            <FormCard title={t("section-death")}>
              {deceasedField}
              {formData.deceased && (
                <div className="grid gap-3.5 sm:grid-cols-2">
                  {deathDateField}
                  {cemeteryField}
                </div>
              )}
            </FormCard>
            <MemberFamily member={member} onOpenMember={onOpenMember} editing />
            {mapEnabled && (
              <FormCard title={t("section-places")}>
                {hometownField}
                {placesLivedField}
              </FormCard>
            )}
            {notesField ? (
              <FormCard title={t("section-biography")}>{notesField}</FormCard>
            ) : (
              !restrictions?.includes("stories") && (
                <PersonBiography member={member} />
              )
            )}
          </div>
        )}
      </div>
    </form>
  );
};
