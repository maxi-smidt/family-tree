import { useEffect, useMemo, useState } from "react";
import { useMemberStore } from "@/hooks/useMemberStore";
import type {
  Gender,
  Member,
  MemberDB,
  MemberSearchHitDB,
} from "@/types/member";
import { memberMatchesSearch } from "@/utils/memberUtils";

const DEBOUNCE_MS = 300;
const MAX_PER_OTHER_WORKSPACE = 4;
const MAX_IN_OTHER_WORKSPACES = 12;

/** What a search row needs to show and tell apart a person. */
export type PersonHit = Pick<
  Member,
  | "id"
  | "firstName"
  | "lastName"
  | "maidenName"
  | "gender"
  | "imageData"
  | "deceased"
  | "date"
>;

export interface WorkspacePeople {
  workspaceId: string;
  workspaceName: string;
  people: PersonHit[];
}

interface ServerHits {
  /** The search these belong to; anything else is out of date. */
  key: string;
  current: MemberDB[];
  others: MemberSearchHitDB[];
  done: boolean;
}

const NO_HITS: ServerHits = { key: "", current: [], others: [], done: true };

const fromRow = (row: MemberDB): PersonHit => ({
  id: row.id,
  firstName: row.firstName,
  lastName: row.lastName,
  maidenName: row.maidenName,
  gender: row.gender as Gender | null,
  imageData: row.imageData,
  deceased: row.deceased,
  date: {
    birth: row.dateOfBirth ?? "",
    death: row.dateOfDeath,
    birthSort: row.dateOfBirthSort,
    deathSort: row.dateOfDeathSort,
  },
});

/**
 * People whose name matches `query`: those in the open workspace first, then
 * (if asked for) those in the other workspaces the user can read. When only part of the
 * open workspace is loaded (a large tree, a branch, a section), the server
 * adds the people who aren't.
 */
export function usePeopleSearch(
  query: string,
  {
    enabled,
    workspaceId,
    limit,
    otherWorkspaces: searchOthers,
  }: {
    enabled: boolean;
    workspaceId: string | undefined;
    limit: number;
    /** Also look through the user's other workspaces. */
    otherWorkspaces: boolean;
  },
) {
  const members = useMemberStore((s) => s.members);
  const windowed = useMemberStore((s) => s.windowed);
  const searchMembers = useMemberStore((s) => s.searchMembers);
  const searchOtherTrees = useMemberStore((s) => s.searchOtherTrees);
  const [hits, setHits] = useState<ServerHits>(NO_HITS);

  const term = enabled ? query.trim() : "";
  const key = term && `${workspaceId ?? ""}:${windowed}:${term}`;

  const askServer = windowed || searchOthers;

  useEffect(() => {
    if (!key || !askServer) return;
    let stale = false;
    const timer = setTimeout(() => {
      void (async () => {
        const current =
          windowed && workspaceId
            ? await searchMembers(workspaceId, term, limit).catch(() => [])
            : [];
        if (stale) return;
        setHits({ key, current, others: [], done: !searchOthers });
        if (!searchOthers) return;
        const others = await searchOtherTrees(
          term,
          workspaceId,
          MAX_PER_OTHER_WORKSPACE,
          MAX_IN_OTHER_WORKSPACES,
        ).catch(() => []);
        if (stale) return;
        setHits({ key, current, others, done: true });
      })();
    }, DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [
    askServer,
    key,
    limit,
    searchMembers,
    searchOthers,
    searchOtherTrees,
    term,
    windowed,
    workspaceId,
  ]);

  const fresh = hits.key === key ? hits : null;

  const people = useMemo(() => {
    if (!term) return [];
    const loaded: PersonHit[] = members.filter((m) =>
      memberMatchesSearch(m, term, {
        birth: m.date.birth,
        death: m.date.death,
      }),
    );
    const known = new Set(loaded.map((p) => p.id));
    const missing = (fresh?.current ?? [])
      .filter((row) => !known.has(row.id))
      .map(fromRow);
    return [...loaded, ...missing].slice(0, limit);
  }, [fresh, limit, members, term]);

  const otherWorkspaces = useMemo(() => {
    const groups = new Map<string, WorkspacePeople>();
    for (const row of fresh?.others ?? []) {
      const group = groups.get(row.workspaceId) ?? {
        workspaceId: row.workspaceId,
        workspaceName: row.workspaceName,
        people: [],
      };
      // Their portraits belong to a workspace that may hide photos.
      group.people.push({ ...fromRow(row), imageData: null });
      groups.set(row.workspaceId, group);
    }
    return [...groups.values()];
  }, [fresh]);

  return {
    people,
    otherWorkspaces,
    searching: Boolean(term) && askServer && !fresh?.done,
  };
}
