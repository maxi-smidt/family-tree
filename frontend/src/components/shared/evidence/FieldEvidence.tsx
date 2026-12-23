import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FileCheck,
  FileText,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useCitationStore } from "@/hooks/useCitationStore";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { CitableField, MemberFieldCitation } from "@/types/citation";
import { Member } from "@/types/member";
import { CitationDialog } from "./CitationDialog";
import { CitationReader } from "./CitationReader";
import { useCanEditEvidence } from "./useCanEditEvidence";

type Props = {
  member: Member;
  /** Fields that are shown as one fact, such as birth date and birthplace. */
  fields: CitableField[];
  /** Only read the evidence; adding and changing it belongs to edit mode. */
  readOnly?: boolean;
};

/**
 * The documents cited for a fact about a person: "2 sources" opens the list.
 * Without any it offers "Add evidence" to people who may edit, and nothing to
 * readers.
 */
export const FieldEvidence = ({ member, fields, readOnly = false }: Props) => {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.evidence" });
  const all = useCitationStore((s) => s.citations);
  const citations = all.filter(
    (c) => c.memberId === member.id && fields.includes(c.field),
  );
  const canEdit = useCanEditEvidence() && !readOnly;
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState<CitableField | null>(null);
  const [editing, setEditing] = useState<MemberFieldCitation | null>(null);
  const [reading, setReading] = useState<MemberFieldCitation | null>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLElement>();
  const anchorRef = useRef<HTMLSpanElement>(null);

  if (citations.length === 0 && !canEdit) return null;

  const cited = fields.filter((f) => citations.some((c) => c.field === f));
  const names = (list: CitableField[]) =>
    list.map((f) => t(`field-lower.${f}`)).join(", ");
  const sourceCount = new Set(citations.map((c) => c.documentId)).size;

  const handleOpenChange = (next: boolean) => {
    if (next) {
      // Portal into the sheet so its scroll lock doesn't swallow the list.
      setPortalContainer(
        anchorRef.current?.closest<HTMLElement>(
          '[data-slot="sheet-content"], [data-slot="dialog-content"]',
        ) ?? undefined,
      );
    }
    setOpen(next);
  };

  const startAdding = (field: CitableField) => {
    setOpen(false);
    setAdding(field);
  };

  const countLabel = t("count-label", {
    count: sourceCount,
    field: names(cited),
  });
  const addLabel = t("add-for", { field: names(fields) });

  return (
    <span ref={anchorRef} className="inline-flex">
      {sourceCount === 0 ? (
        <Button
          type="button"
          variant="outline"
          aria-label={addLabel}
          title={addLabel}
          className="h-5 shrink-0 gap-0.5 rounded-full border-dashed px-1.5 text-[11px] font-medium text-muted-foreground shadow-none has-[>svg]:px-1.5 pointer-coarse:h-7"
          onClick={() => startAdding(fields[0])}
        >
          <Plus className="size-3" />
          {t("add-short")}
        </Button>
      ) : (
        <Popover open={open} onOpenChange={handleOpenChange}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              aria-label={countLabel}
              title={countLabel}
              className={cn(
                "h-5 shrink-0 gap-1 rounded-full bg-primary-soft px-1.5 text-[11px] font-semibold text-primary hover:bg-primary-soft/80 hover:text-primary has-[>svg]:px-1.5 pointer-coarse:h-7",
                citations.some((c) => c.quoteFound === false) &&
                  "bg-warning-soft text-warning hover:bg-warning-soft/80 hover:text-warning",
              )}
            >
              <FileCheck className="size-3" />
              {t("source-count", { count: sourceCount })}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            portalContainer={portalContainer}
            className="flex max-h-[60vh] w-[min(24rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto p-3"
          >
            {cited.map((field) => {
              const list = citations.filter((c) => c.field === field);
              return (
                <section key={field} className="flex flex-col gap-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold">
                      {t("title", { field: names([field]) })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("source-count", { count: list.length })}
                    </p>
                  </div>
                  <ul className="flex flex-col gap-2">
                    {list.map((citation) => (
                      <CitationCard
                        key={citation.id}
                        citation={citation}
                        canEdit={canEdit}
                        onRead={() => {
                          setOpen(false);
                          setReading(citation);
                        }}
                        onEdit={() => {
                          setOpen(false);
                          setEditing(citation);
                        }}
                      />
                    ))}
                  </ul>
                  {canEdit && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="border-dashed shadow-none"
                      onClick={() => startAdding(field)}
                    >
                      <Plus />
                      {t("add")}
                    </Button>
                  )}
                </section>
              );
            })}
          </PopoverContent>
        </Popover>
      )}
      {(adding || editing) && (
        <CitationDialog
          open
          onOpenChange={(next) => {
            if (!next) {
              setAdding(null);
              setEditing(null);
            }
          }}
          memberId={member.id}
          field={editing?.field ?? adding ?? undefined}
          citation={editing ?? undefined}
        />
      )}
      {reading && (
        <CitationReader citation={reading} onClose={() => setReading(null)} />
      )}
    </span>
  );
};

/** One cited document in the field's evidence list. */
export const CitationCard = ({
  citation,
  canEdit,
  onRead,
  onEdit,
}: {
  citation: MemberFieldCitation;
  canEdit: boolean;
  onRead: () => void;
  onEdit: () => void;
}) => {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.evidence" });
  const documents = useDocumentStore((s) => s.documents);
  const addCitation = useCitationStore((s) => s.addCitation);
  const removeCitation = useCitationStore((s) => s.removeCitation);
  const document = documents.find((d) => d.id === citation.documentId);
  const file = document?.files.find((f) => f.id === citation.fileId) ?? null;
  const readable = file?.kind === "file";

  const where = [
    file
      ? file.filename || t("untitled-file")
      : citation.fileId
        ? null
        : t("whole-document"),
    citation.page ? t("page", { page: citation.page }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const remove = async () => {
    try {
      await removeCitation(citation.id);
      toast.success(t("removed"), {
        action: {
          label: t("undo"),
          onClick: () =>
            void addCitation({
              memberId: citation.memberId,
              field: citation.field,
              documentId: citation.documentId,
              fileId: citation.fileId,
              page: citation.page,
              quote: citation.quote,
              quotePrefix: citation.quotePrefix,
              quoteSuffix: citation.quoteSuffix,
              note: citation.note,
            }).catch(() => toast.error(t("error-save"))),
        },
      });
    } catch {
      toast.error(t("error-remove"));
    }
  };

  return (
    <li className="rounded-lg border bg-muted/30 p-2.5">
      <div className="flex items-start gap-2">
        <FileText
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold">
            {document?.title ?? t("unknown-document")}
          </p>
          {where && (
            <p className="truncate text-xs text-muted-foreground">{where}</p>
          )}
        </div>
        {canEdit && (
          <div className="flex shrink-0 gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("edit")}
              title={t("edit")}
              onClick={onEdit}
            >
              <Pencil className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("remove")}
              title={t("remove")}
              className="hover:text-destructive"
              onClick={() => void remove()}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        )}
      </div>
      {citation.quote && (
        <blockquote className="mt-2 rounded-md bg-card px-2 py-1.5 text-[13px] leading-relaxed">
          {citation.quotePrefix && (
            <span className="text-muted-foreground">
              …{lastWords(citation.quotePrefix)}{" "}
            </span>
          )}
          <mark className="rounded-sm bg-warning-soft px-0.5 text-foreground">
            {citation.quote}
          </mark>
          {citation.quoteSuffix && (
            <span className="text-muted-foreground">
              {" "}
              {firstWords(citation.quoteSuffix)}…
            </span>
          )}
        </blockquote>
      )}
      {citation.quoteFound === false && (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-warning">
          <TriangleAlert className="mt-px size-3.5 shrink-0" />
          {t("quote-not-found")}
        </p>
      )}
      {citation.note && (
        <p className="mt-1.5 text-xs whitespace-pre-line text-muted-foreground">
          {citation.note}
        </p>
      )}
      {readable && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="mt-1 h-auto px-0 py-0 text-xs"
          onClick={onRead}
        >
          {t("open-reader")}
        </Button>
      )}
    </li>
  );
};

/** A few words of the saved context next to the quote. */
function lastWords(text: string, count = 4): string {
  return text.trim().split(/\s+/).slice(-count).join(" ");
}

function firstWords(text: string, count = 4): string {
  return text.trim().split(/\s+/).slice(0, count).join(" ");
}
