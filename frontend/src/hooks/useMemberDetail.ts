import { useCallback, useEffect, useRef, useState } from "react";
import { useMemberStore } from "@/hooks/useMemberStore";

export type MemberDetailStatus = "loading" | "ready" | "failed";

/**
 * Load a member's details (notes and the like, which lists omit) while a
 * profile is open. Every refresh of the store makes them due again; that
 * reload runs in the background, so an open form is never replaced by a
 * loading state.
 */
export const useMemberDetail = (
  memberId: string | undefined,
  enabled: boolean,
) => {
  const fetchMemberDetail = useMemberStore((s) => s.fetchMemberDetail);
  const detailEpoch = useMemberStore((s) => s.detailEpoch);
  const isFresh = useMemberStore(
    (s) => !!memberId && s.detailLoadedIds.has(memberId),
  );
  // The outcome for the open profile. Once ready it stays ready: a failed
  // background reload keeps what is on screen.
  const [settled, setSettled] = useState<{
    memberId: string;
    ok: boolean;
  } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const memberIdRef = useRef(memberId);
  memberIdRef.current = memberId;

  const load = useCallback(
    async (id: string, isActive: () => boolean) => {
      const detail = await fetchMemberDetail(id).catch(() => undefined);
      if (!isActive()) return;
      setSettled((current) =>
        current?.memberId === id && current.ok
          ? current
          : { memberId: id, ok: !!detail },
      );
    },
    [fetchMemberDetail],
  );

  useEffect(() => {
    if (!enabled || !memberId) {
      setSettled(null);
      return;
    }
    let active = true;
    void load(memberId, () => active);
    return () => {
      active = false;
    };
  }, [enabled, memberId, detailEpoch, load]);

  const retry = useCallback(async () => {
    if (!memberId) return;
    setRetrying(true);
    await load(memberId, () => memberIdRef.current === memberId);
    setRetrying(false);
  }, [load, memberId]);

  const outcome = settled?.memberId === memberId ? settled : null;
  const status: MemberDetailStatus = outcome
    ? outcome.ok
      ? "ready"
      : "failed"
    : !enabled || isFresh
      ? "ready"
      : "loading";

  return { status, retrying, retry };
};
