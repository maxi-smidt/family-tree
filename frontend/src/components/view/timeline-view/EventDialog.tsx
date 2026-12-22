import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useEventStore } from "@/hooks/useEventStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { Event, EventInput } from "@/types/event";
import {
  PREDEFINED_EVENT_TYPES,
  CUSTOM_EVENT_TYPE,
  getEventTypeInfo,
} from "@/types/eventTypes";
import { PartialDatePicker } from "@/components/ui/partial-date-picker";
import { MultiSelect } from "@/components/ui/multi-select";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { useGuardedClose } from "@/hooks/useGuardedClose";
import { birthNameContext, getMemberOptions } from "@/utils/memberUtils";
import { isValidPartialDate } from "@/utils/dateUtils";
import { DocumentLinkField } from "@/components/shared/member-sheet/DocumentLinkField";
import { LocationInput } from "@/components/shared/LocationInput";

interface EventDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event?: Event | null;
  initialMemberId?: string;
}

interface FormValues {
  formData: Omit<EventInput, "eventType">;
  selectedCategory: string;
  customLabel: string;
  selectedMemberIds: string[];
  selectedDocumentIds: string[];
}

/** The form's content as text, to tell whether anything was changed. */
const formValues = (values: FormValues) => JSON.stringify(values);

export const EventDialog = ({
  open,
  onOpenChange,
  event,
  initialMemberId,
}: EventDialogProps) => {
  const { t, i18n } = useTranslation();
  const tDialog = (key: string) => t(`sheet.member-sheet.events.dialog.${key}`);
  const { addEvent, updateEvent } = useEventStore();
  const { members } = useMemberStore();

  const [formData, setFormData] = useState<Omit<EventInput, "eventType">>({
    date: new Date().toISOString().split("T")[0],
    location: "",
    description: "",
  });
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [customLabel, setCustomLabel] = useState<string>("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);

  const isCustom = selectedCategory === CUSTOM_EVENT_TYPE;
  const effectiveEventType = isCustom ? customLabel.trim() : selectedCategory;

  const [initialValues, setInitialValues] = useState<string | null>(null);
  const isDirty =
    initialValues !== null &&
    initialValues !==
      formValues({
        formData,
        selectedCategory,
        customLabel,
        selectedMemberIds,
        selectedDocumentIds,
      });

  useEffect(() => {
    if (!open) {
      setInitialValues(null);
      return;
    }
    const predefined = event && getEventTypeInfo(event.eventType).predefined;
    const values = {
      formData: {
        date: event ? event.date : new Date().toISOString().split("T")[0],
        location: event?.location || "",
        description: event?.description || "",
      },
      selectedCategory: !event
        ? ""
        : predefined
          ? predefined.value
          : CUSTOM_EVENT_TYPE,
      customLabel: event && !predefined ? event.eventType : "",
      selectedMemberIds: event
        ? event.linkedMemberIds || []
        : initialMemberId
          ? [initialMemberId]
          : [],
      selectedDocumentIds: event?.documentIds || [],
    };
    setInitialValues(formValues(values));
    setFormData(values.formData);
    setSelectedCategory(values.selectedCategory);
    setCustomLabel(values.customLabel);
    setSelectedMemberIds(values.selectedMemberIds);
    setSelectedDocumentIds(values.selectedDocumentIds);
    setDateError(null);
  }, [event, initialMemberId, open]);

  const isComplete = !!effectiveEventType && selectedMemberIds.length > 0;

  const persist = async (): Promise<boolean> => {
    if (!isComplete) {
      toast.error(t("unsaved-changes.incomplete"));
      return false;
    }
    if (!isValidPartialDate(formData.date)) {
      setDateError(tDialog("date-invalid"));
      return false;
    }
    setDateError(null);

    const eventInput: EventInput = {
      ...formData,
      eventType: effectiveEventType,
    };

    setSubmitting(true);
    try {
      if (event) {
        await updateEvent(
          event.id,
          eventInput,
          selectedMemberIds,
          selectedDocumentIds,
        );
      } else {
        await addEvent(selectedMemberIds, eventInput, selectedDocumentIds);
      }
      onOpenChange(false);
      return true;
    } catch {
      toast.error(tDialog("error-save"));
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const { save, guardClose } = useGuardedClose({ isDirty, save: persist });
  const handleOpenChange = (next: boolean) =>
    next ? onOpenChange(true) : guardClose(() => onOpenChange(false));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Stop the submit from bubbling through the portal to the surrounding
    // member-edit form, which would save the member and close the sheet.
    e.stopPropagation();
    void save();
  };

  const memberOptions = getMemberOptions(members, (name, gender) =>
    t("common.nee", { name, context: birthNameContext(gender) }),
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-125">
        <DialogHeader>
          <DialogTitle>
            {event ? tDialog("title-edit") : tDialog("title-add")}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-4 py-4 px-1">
            <div className="space-y-2">
              <Label htmlFor="members">{tDialog("linked-members")} *</Label>
              <MultiSelect
                options={memberOptions}
                onValueChange={setSelectedMemberIds}
                defaultValue={selectedMemberIds}
                placeholder={tDialog("linked-members-placeholder")}
                variant="inverted"
                maxCount={5}
                hideSelectedOptions
              />
              <p className="text-xs text-muted-foreground">
                {tDialog("linked-members-description")}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="eventType">{tDialog("event-type")} *</Label>
              <Select
                value={selectedCategory}
                onValueChange={setSelectedCategory}
              >
                <SelectTrigger id="eventType">
                  <SelectValue
                    placeholder={tDialog("event-type-placeholder")}
                  />
                </SelectTrigger>
                <SelectContent>
                  {PREDEFINED_EVENT_TYPES.map((opt) => {
                    const Icon = opt.icon;
                    return (
                      <SelectItem key={opt.value} value={opt.value}>
                        <span className="flex items-center gap-2">
                          <Icon className="w-4 h-4 text-muted-foreground" />
                          {i18n.t(`event-types.${opt.labelKey}`)}
                        </span>
                      </SelectItem>
                    );
                  })}
                  <SelectItem value={CUSTOM_EVENT_TYPE}>
                    <span className="flex items-center gap-2">
                      {tDialog("custom")}
                    </span>
                  </SelectItem>
                </SelectContent>
              </Select>
              {isCustom && (
                <Input
                  id="customLabel"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder={tDialog("custom-placeholder")}
                  required
                />
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="date">{tDialog("date")} *</Label>
              <PartialDatePicker
                placeholder={tDialog("date-placeholder")}
                value={formData.date || null}
                onChange={(value) =>
                  setFormData({ ...formData, date: value ?? "" })
                }
              />
              {dateError && (
                <p className="text-sm text-destructive">{dateError}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="location">{tDialog("location")}</Label>
              <LocationInput
                id="location"
                value={formData.location}
                onChange={(location) => setFormData({ ...formData, location })}
                placeholder={tDialog("location-placeholder")}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">{tDialog("description")}</Label>
              <Textarea
                id="description"
                value={formData.description || ""}
                onChange={(e) =>
                  setFormData({ ...formData, description: e.target.value })
                }
                placeholder={tDialog("description-placeholder")}
                rows={4}
              />
            </div>

            <DocumentLinkField
              documentIds={selectedDocumentIds}
              onChange={setSelectedDocumentIds}
              seedMemberIds={selectedMemberIds}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleOpenChange(false)}
            >
              {tDialog("cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              shortcut="save"
              disabled={submitting || !isComplete}
            >
              {event ? tDialog("update") : tDialog("add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
