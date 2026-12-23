import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { PARENT_RELATION_TYPE } from "@/types/member";
import { getMemberFullName } from "@/utils/memberUtils";
import { resolveRelationLabel } from "@/utils/relationLabelUtils";
import {
  eligibleRelatives,
  NewRelative,
  parentIdsOf,
  possibleOtherParents,
} from "@/utils/relatives";
import { MemberPicker } from "./MemberPicker";

// Radix reserves the empty string for "no selection".
const NO_OTHER_PARENT = "none";

const labelClassName =
  "text-[12px] font-semibold text-muted-foreground uppercase";

interface RelativeFieldsProps {
  relative: NewRelative;
  onRelativeChange: (relative: NewRelative) => void;
  /** Someone already in the tree, picked instead of a new person. */
  existingId: string | null;
  onExistingChange: (memberId: string | null) => void;
}

/** How the person being added is related, and who they are if already known. */
export const RelativeFields = ({
  relative,
  onRelativeChange,
  existingId,
  onExistingChange,
}: RelativeFieldsProps) => {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.new-relative" });
  const { t: tRelation } = useTranslation(undefined, {
    keyPrefix: "common.relation-types",
  });
  const members = useMemberStore((s) => s.members);
  const relationTypes = useWorkspaceStore((s) => s.relationTypes);

  const eligible = useMemo(
    () => eligibleRelatives(relative, members),
    [relative, members],
  );
  const otherParents = useMemo(
    () =>
      relative.kind === "child"
        ? possibleOtherParents(relative.anchorId, members)
        : [],
    [relative, members],
  );
  const existing = members.find((m) => m.id === existingId);
  // Someone who has a parent already keeps them as the other one.
  const showOtherParent =
    otherParents.length > 0 &&
    (!existing || parentIdsOf(existing).length === 0);

  return (
    <div className="mt-4 flex flex-col gap-4 border-b pb-4">
      {relative.kind === "partner" && (
        <Field>
          <FieldLabel className={labelClassName}>
            {t("relationship-field")}
          </FieldLabel>
          <Select
            value={relative.relationType}
            onValueChange={(relationType) =>
              onRelativeChange({ ...relative, relationType })
            }
          >
            <SelectTrigger
              size="sm"
              className="w-full shadow-none"
              aria-label={t("relationship-field")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {relationTypes
                .filter((type) => type.id !== PARENT_RELATION_TYPE)
                .map((type) => (
                  <SelectItem key={type.id} value={type.id}>
                    {resolveRelationLabel(type, tRelation)}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </Field>
      )}

      {relative.kind === "child" && showOtherParent && (
        <Field>
          <FieldLabel className={labelClassName}>
            {t("other-parent-field")}
          </FieldLabel>
          <Select
            value={relative.otherParentId ?? NO_OTHER_PARENT}
            onValueChange={(value) =>
              onRelativeChange({
                ...relative,
                otherParentId: value === NO_OTHER_PARENT ? null : value,
              })
            }
          >
            <SelectTrigger
              size="sm"
              className="w-full shadow-none"
              aria-label={t("other-parent-field")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {otherParents.map((parent) => (
                <SelectItem key={parent.id} value={parent.id}>
                  {getMemberFullName(parent)}
                </SelectItem>
              ))}
              <SelectItem value={NO_OTHER_PARENT}>
                {t("other-parent-unknown")}
              </SelectItem>
            </SelectContent>
          </Select>
        </Field>
      )}

      {eligible.length > 0 && (
        <Field>
          <FieldLabel className={labelClassName}>
            {t("existing-field")}
          </FieldLabel>
          <MemberPicker
            members={eligible}
            value={existingId}
            onChange={onExistingChange}
            placeholder={t("existing-placeholder")}
            noResultsText={t("existing-no-results")}
          />
        </Field>
      )}
    </div>
  );
};
