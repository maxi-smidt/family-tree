import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDeleteDialog } from "@/components/shared/dialog/ConfirmDeleteDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCitationStore } from "@/hooks/useCitationStore";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { CITABLE_FIELDS } from "@/types/citation";
import type { Document } from "@/types/document";
import type { Member } from "@/types/member";
import { formatDate, sortByDateDesc } from "@/utils/dateUtils";
import { DocumentDialog } from "./DocumentDialog";
import { DocumentFileReaderTrigger } from "./DocumentFileTextDialog";
import { DocumentFileList } from "./DocumentFiles";
import { PanelSection } from "./PanelSection";
import { reportSaveError } from "@/lib/saveError";

type Props = {
  member: Member;
  /** Offer adding, editing and deleting. */
  canEdit: boolean;
};

/** The person's documents: what each is cited for, and a way to read it. */
export const MemberDocuments = ({ member, canEdit }: Props) => {
  const { t } = useTranslation(undefined, {
    keyPrefix: "sheet.member-sheet.documents",
  });
  const { t: tEvidence } = useTranslation(undefined, {
    keyPrefix: "sheet.evidence",
  });
  const allDocuments = useDocumentStore((s) => s.documents);
  const removeDocument = useDocumentStore((s) => s.removeDocument);
  const citations = useCitationStore((s) => s.citations);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingDocument, setEditingDocument] = useState<Document | null>(null);
  const [documentToDelete, setDocumentToDelete] = useState<Document | null>(
    null,
  );
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const documents = sortByDateDesc(
    allDocuments.filter((doc) => doc.memberIds.includes(member.id)),
    (doc) => doc.documentDate,
  );

  const openDialog = (doc: Document | null) => {
    setEditingDocument(doc);
    setIsDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (documentToDelete) {
      if (await reportSaveError(removeDocument(documentToDelete.id)))
        setDocumentToDelete(null);
    }
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const citedFor = (doc: Document) =>
    CITABLE_FIELDS.filter((field) =>
      citations.some(
        (c) =>
          c.memberId === member.id &&
          c.documentId === doc.id &&
          c.field === field,
      ),
    )
      .map((field) => tEvidence(`field-lower.${field}`))
      .join(", ");

  return (
    <>
      <PanelSection
        title={t("title")}
        count={documents.length}
        actions={
          canEdit && (
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={() => openDialog(null)}
            >
              <Plus />
              {t("add")}
            </Button>
          )
        }
      >
        {documents.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("no-documents")}</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {documents.map((doc) => {
              const isExpanded = expandedIds.has(doc.id);
              const Chevron = isExpanded ? ChevronDown : ChevronRight;
              const uploads = doc.files.filter((file) => file.kind === "file");
              const facts = citedFor(doc);
              return (
                <li key={doc.id} className="px-3 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpanded(doc.id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-left"
                    >
                      <Chevron
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className="block truncate text-sm font-semibold"
                          title={doc.title}
                        >
                          {doc.title}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {[
                            doc.documentDate && formatDate(doc.documentDate),
                            tEvidence("files", { count: doc.files.length }),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                        {facts && (
                          <span className="block text-xs text-muted-foreground">
                            {t("cited-for", { facts })}
                          </span>
                        )}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      {uploads.some((file) => file.hasText) && (
                        <Badge variant="muted">{tEvidence("has-text")}</Badge>
                      )}
                      {uploads.length > 0 && (
                        <DocumentFileReaderTrigger
                          documentId={doc.id}
                          file={uploads[0]}
                        >
                          <Button size="sm" variant="outline" type="button">
                            {t("read")}
                          </Button>
                        </DocumentFileReaderTrigger>
                      )}
                      {canEdit && (
                        <>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            type="button"
                            aria-label={t("edit")}
                            onClick={() => openDialog(doc)}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            type="button"
                            aria-label={t("delete-dialog.title")}
                            onClick={() => setDocumentToDelete(doc)}
                          >
                            <Trash2 />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  {isExpanded && (
                    <div className="pl-6">
                      {doc.description && (
                        <p className="mt-1 text-xs whitespace-pre-wrap text-muted-foreground">
                          {doc.description}
                        </p>
                      )}
                      <DocumentFileList documentId={doc.id} files={doc.files} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PanelSection>

      <DocumentDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        document={editingDocument}
        initialMemberIds={[member.id]}
      />

      <ConfirmDeleteDialog
        open={!!documentToDelete}
        onOpenChange={(open) => !open && setDocumentToDelete(null)}
        onConfirm={handleDeleteConfirm}
        title={t("delete-dialog.title")}
        description={t("delete-dialog.description")}
        cancelText={t("delete-dialog.cancel")}
        confirmText={t("delete-dialog.delete")}
      />
    </>
  );
};
