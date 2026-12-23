import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { CitationDialog } from "@/components/shared/evidence/CitationDialog";
import { Button } from "@/components/ui/button";
import type { CitableField } from "@/types/citation";
import type { Member } from "@/types/member";
import { citableFieldValue } from "@/utils/citations";
import { formatDate } from "@/utils/dateUtils";
import { getMemberFullName } from "@/utils/memberUtils";
import { PanelSection } from "./PanelSection";
import { TaskDialog } from "./TaskDialog";

type Props = {
  member: Member;
  /** Facts no document is cited for. */
  missing: CitableField[];
  /** Offer citing a document. */
  canCite: boolean;
  /** Offer noting the gap as a research task. */
  canAddTask: boolean;
};

/** What is known about a person but not backed by any document yet. */
export const MemberEvidenceGaps = ({
  member,
  missing,
  canCite,
  canAddTask,
}: Props) => {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.research" });
  const { t: tEvidence } = useTranslation(undefined, {
    keyPrefix: "sheet.evidence",
  });
  const [citing, setCiting] = useState<CitableField | null>(null);
  const [taskFor, setTaskFor] = useState<CitableField | null>(null);

  const valueOf = (field: CitableField) => {
    const value = citableFieldValue(member, field);
    return field.startsWith("date_") ? formatDate(value) || value : value;
  };

  return (
    <>
      {missing.length > 0 && (
        <PanelSection title={t("gaps-title")} count={missing.length}>
          <ul className="flex flex-col gap-1.5">
            {missing.map((field) => (
              <li
                key={field}
                className="flex items-center gap-2 rounded-lg border border-l-[3px] border-l-warning bg-card px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {tEvidence(`field.${field}`)}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {valueOf(field)}
                  </p>
                </div>
                {canAddTask && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setTaskFor(field)}
                  >
                    <Plus />
                    {t("add-task")}
                  </Button>
                )}
                {canCite && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={tEvidence("add-for", {
                      field: tEvidence(`field-lower.${field}`),
                    })}
                    onClick={() => setCiting(field)}
                  >
                    <Plus />
                    {tEvidence("add-short")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </PanelSection>
      )}
      {citing && (
        <CitationDialog
          open
          onOpenChange={(open) => !open && setCiting(null)}
          memberId={member.id}
          field={citing}
        />
      )}
      <TaskDialog
        open={!!taskFor}
        onOpenChange={(open) => !open && setTaskFor(null)}
        initialMemberId={member.id}
        initialTitle={
          taskFor
            ? t("task-title", {
                field: tEvidence(`field-lower.${taskFor}`),
                name: getMemberFullName(member),
              })
            : undefined
        }
      />
    </>
  );
};
