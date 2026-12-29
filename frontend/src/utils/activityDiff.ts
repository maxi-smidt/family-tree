import type { TFunction } from "i18next";
import { formatDate } from "@/utils/dateUtils";

type Values = Record<string, unknown>;

/** One changed field of an activity entry, in words. */
export interface ActivityChange {
  field: string;
  label: string;
  /** Left out where the raw values say nothing, e.g. ids and lists. */
  values?: { before: string; after: string };
}

const isRecord = (value: unknown): value is Values =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The access of a share is stored as one object; its areas are the fields. */
const flattenLevels = (values: Values): Values => {
  const { levels, ...rest } = values;
  if (!isRecord(levels)) return values;
  return {
    ...rest,
    ...Object.fromEntries(
      Object.entries(levels).map(([area, level]) => [`levels.${area}`, level]),
    ),
  };
};

/**
 * Turn the recorded before and after values into labelled, readable changes.
 * The log stores column names ("first_name"), codes and ids.
 */
export function describeChanges(
  rawBefore: Values,
  rawAfter: Values,
  t: TFunction,
): ActivityChange[] {
  const before = flattenLevels(rawBefore);
  const after = flattenLevels(rawAfter);

  const labels: Record<string, string> = {
    academic_title: t("sheet.edit-mode.academic-title-field"),
    first_name: t("sheet.edit-mode.firstname-field"),
    middle_names: t("sheet.edit-mode.middle-names-field"),
    baptismal_name: t("sheet.edit-mode.baptismal-name-field"),
    last_name: t("sheet.edit-mode.lastname-field"),
    maiden_name: t("sheet.edit-mode.maiden-field"),
    gender: t("sheet.edit-mode.gender-field"),
    date_of_birth: t("sheet.edit-mode.born-field"),
    date_of_death: t("sheet.edit-mode.death-field"),
    birthplace: t("sheet.edit-mode.birthplace-field"),
    hometown: t("sheet.edit-mode.hometown-field"),
    cemetery: t("sheet.edit-mode.cemetery-field"),
    places_lived: t("sheet.edit-mode.places-lived-field"),
    additional_data: t("sheet.edit-mode.notes-field"),
    deceased: t("sheet.edit-mode.deceased-field"),
    adopted: t("sheet.edit-mode.adopted-field"),
    name: t("activity-view.field-name"),
    owner_id: t("activity-view.field-owner"),
    public_role: t("activity-view.field-public"),
    restrictions: t("activity-view.field-restrictions"),
  };

  const labelOf = (field: string): string => {
    if (field.startsWith("levels."))
      return t(`dialog.share-tree.access.areas.${field.slice(7)}`);
    // A field this version doesn't know yet is still better in plain letters.
    return labels[field] ?? field.replace(/_/g, " ");
  };

  const valueOf = (field: string, value: unknown): string | null => {
    if (field === "owner_id" || field === "places_lived") return null;
    if (field === "public_role")
      return value ? t("activity-view.yes") : t("activity-view.no");
    if (typeof value === "boolean")
      return value ? t("activity-view.yes") : t("activity-view.no");
    if (Array.isArray(value)) {
      if (value.length === 0) return "—";
      return value
        .map((domain) => t(`dialog.share-tree.domains.${String(domain)}`))
        .join(", ");
    }
    if (value === null || value === undefined || value === "") return "—";
    if (typeof value === "object") return null;
    const text = String(value);
    if (field.startsWith("levels."))
      return t(`dialog.share-tree.access.levels.${text}`);
    if (field === "gender") return t(`common.gender.${text}`);
    if (field === "date_of_birth" || field === "date_of_death")
      return formatDate(text) || text;
    return text;
  };

  return Object.keys(before)
    .filter(
      (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
    )
    .map((field) => {
      const from = valueOf(field, before[field]);
      const to = valueOf(field, after[field]);
      return {
        field,
        label: labelOf(field),
        ...(from !== null && to !== null
          ? { values: { before: from, after: to } }
          : {}),
      };
    });
}
