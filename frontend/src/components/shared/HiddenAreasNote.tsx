import { EyeOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useHiddenAreasNote } from "@/hooks/useHiddenAreasNote";
import { Workspace } from "@/types/workspace";

type Props = {
  trees: (Workspace | null | undefined)[];
};

/** Says which areas an export or copy leaves out, because the current user
 *  can't see them. Renders nothing when they see everything. */
export const HiddenAreasNote = ({ trees }: Props) => {
  const { t } = useTranslation(undefined, { keyPrefix: "dialog.hidden-areas" });
  const noteFor = useHiddenAreasNote();
  const notes = trees.flatMap((tree) => {
    const note = noteFor(tree);
    return tree && note ? [{ id: tree.id, note }] : [];
  });
  if (notes.length === 0) return null;

  return (
    <div
      role="note"
      aria-label={t("label")}
      className="flex gap-2 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground"
    >
      <EyeOff aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <div className="space-y-1">
        {notes.map(({ id, note }) => (
          <p key={id}>{note}</p>
        ))}
      </div>
    </div>
  );
};
