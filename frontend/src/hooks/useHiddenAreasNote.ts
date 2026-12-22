import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Workspace } from "@/types/workspace";
import { hiddenAreas } from "@/utils/accessLevels";

/** Returns a function that words which areas of a tree an export or copy
 *  leaves out for the current user, or null when nothing is. */
export function useHiddenAreasNote() {
  const { t } = useTranslation(undefined, { keyPrefix: "dialog" });
  return useCallback(
    (tree: Workspace | null | undefined): string | null => {
      const areas = hiddenAreas(tree);
      if (!tree || areas.length === 0) return null;
      return t("hidden-areas.note", {
        name: tree.name,
        areas: areas
          .map((area) => t(`share-tree.access.areas.${area}`))
          .join(", "),
      });
    },
    [t],
  );
}
