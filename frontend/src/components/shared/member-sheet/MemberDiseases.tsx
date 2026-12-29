import { Member } from "@/types/member";
import { useMemberStore } from "@/hooks/useMemberStore";
import { Button } from "@/components/ui/button";
import { Lock, Plus, Pencil, Trash2 } from "lucide-react";
import { DiseaseDialog } from "./DiseaseDialog";
import { useTranslation } from "react-i18next";
import { useId, useState } from "react";
import { Disease } from "@/types/disease";
import { ConfirmDeleteDialog } from "@/components/shared/dialog/ConfirmDeleteDialog";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/utils/dateUtils";
import { reportSaveError } from "@/lib/saveError";

type Props = {
  member: Member;
  canEdit: boolean;
};

/**
 * Genetic conditions as a private card: closed until someone asks for it, so
 * it isn't on screen by accident. Only people with Health access get here.
 */
export const MemberDiseases = ({ member, canEdit }: Props) => {
  const { t } = useTranslation(undefined, {
    keyPrefix: "sheet.member-sheet.diseases",
  });
  const { t: tRoot } = useTranslation();
  const { removeDisease } = useMemberStore();

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingDisease, setEditingDisease] = useState<Disease | undefined>(
    undefined,
  );
  const [diseaseToDelete, setDiseaseToDelete] = useState<Disease | null>(null);
  const headingId = useId();
  const [isOpen, setIsOpen] = useState(false);

  const diseases = member.diseases || [];

  const handleAdd = () => {
    setEditingDisease(undefined);
    setIsDialogOpen(true);
    // The new condition should be there once it is saved.
    setIsOpen(true);
  };

  const handleEdit = (disease: Disease) => {
    setEditingDisease(disease);
    setIsDialogOpen(true);
  };

  const openDeleteDialog = (disease: Disease) => {
    setDiseaseToDelete(disease);
  };

  const closeDeleteDialog = () => {
    setDiseaseToDelete(null);
  };

  const handleDelete = async () => {
    if (diseaseToDelete) {
      if (await reportSaveError(removeDisease(member.id, diseaseToDelete.id)))
        closeDeleteDialog();
    }
  };

  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case "affected":
        return "destructive";
      case "carrier":
        return "secondary";
      default:
        return "outline";
    }
  };

  return (
    <>
      <section
        aria-labelledby={headingId}
        data-slot="member-health"
        className="rounded-xl border bg-card px-3.5 py-2.5"
      >
        <div className="flex items-center gap-3">
          <Lock
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
          <div className="min-w-0 flex-1">
            <h3 id={headingId} className="text-sm font-semibold">
              {t("title")}
            </h3>
            <p className="text-xs text-muted-foreground">
              {[t("count", { count: diseases.length }), t("private")].join(
                " · ",
              )}
            </p>
          </div>
          {canEdit && (
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={handleAdd}
            >
              <Plus />
              {t("add")}
            </Button>
          )}
          {diseases.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              type="button"
              aria-expanded={isOpen}
              onClick={() => setIsOpen((open) => !open)}
            >
              {isOpen ? t("hide") : t("show")}
            </Button>
          )}
        </div>
        {isOpen && diseases.length > 0 && (
          <div className="mt-2.5 divide-y border-t">
            {diseases.map((disease) => (
              <div key={disease.id} className="py-2.5">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-medium">{disease.name}</span>
                      <Badge
                        variant={getStatusBadgeVariant(disease.carrierStatus)}
                      >
                        {t(`dialog.carrier-status-${disease.carrierStatus}`)}
                      </Badge>
                    </div>
                    <div className="flex flex-col gap-1">
                      {disease.inheritancePattern !== "unknown" && (
                        <p className="text-xs text-muted-foreground">
                          {t(
                            `dialog.inheritance-pattern-${disease.inheritancePattern.replace(/_/g, "-")}`,
                          )}
                        </p>
                      )}
                      {disease.diagnosisDate && (
                        <p className="text-sm text-muted-foreground">
                          {formatDate(disease.diagnosisDate)}
                        </p>
                      )}
                    </div>
                    {disease.notes && (
                      <p className="text-sm mt-2">{disease.notes}</p>
                    )}
                  </div>
                  {canEdit && (
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        type="button"
                        onClick={() => handleEdit(disease)}
                        aria-label={tRoot(
                          "sheet.member-sheet.diseases.dialog.title-edit",
                        )}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        type="button"
                        onClick={() => openDeleteDialog(disease)}
                        aria-label={tRoot(
                          "sheet.member-sheet.diseases.delete-dialog.title",
                        )}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <DiseaseDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        disease={editingDisease}
        memberId={member.id}
      />

      <ConfirmDeleteDialog
        open={!!diseaseToDelete}
        onOpenChange={closeDeleteDialog}
        onConfirm={handleDelete}
        title={t("delete-dialog.title")}
        description={t("delete-dialog.description")}
        cancelText={t("delete-dialog.cancel")}
        confirmText={t("delete-dialog.delete")}
      />
    </>
  );
};
