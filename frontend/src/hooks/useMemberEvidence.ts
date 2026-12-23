import { useCitationStore, useLoadCitations } from "@/hooks/useCitationStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import type { CitableField } from "@/types/citation";
import type { Member } from "@/types/member";
import { filledCitableFields } from "@/utils/citations";

export interface MemberEvidence {
  /** Whether the viewer may see evidence at all; it belongs to Documents. */
  enabled: boolean;
  /** The recorded names, dates and birthplace. */
  facts: CitableField[];
  /** Those of them that no document is cited for. */
  missing: CitableField[];
}

/** How well a person's key facts are backed by documents. */
export function useMemberEvidence(member: Member): MemberEvidence {
  const enabled = useWorkspaceStore(
    (s) => !s.selectedTree?.restrictions?.includes("sources"),
  );
  useLoadCitations(enabled);
  const citations = useCitationStore((s) => s.citations);
  if (!enabled) return { enabled, facts: [], missing: [] };
  const cited = new Set(
    citations.filter((c) => c.memberId === member.id).map((c) => c.field),
  );
  const facts = filledCitableFields(member);
  return { enabled, facts, missing: facts.filter((f) => !cited.has(f)) };
}
