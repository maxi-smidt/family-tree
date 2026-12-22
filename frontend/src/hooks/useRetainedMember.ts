import { useRef } from "react";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { Member } from "@/types/member";

/**
 * The store's current version of a member. When a refresh drops the member (a
 * windowed canvas reloads only its first page, or someone else deleted them),
 * the last version is kept, so an open profile doesn't vanish mid-edit.
 */
export const useRetainedMember = (memberId: string | null): Member | null => {
  const workspaceId = useWorkspaceStore((s) => s.selectedTree?.id);
  const live = useMemberStore((s) =>
    memberId ? s.members.find((m) => m.id === memberId) : undefined,
  );
  const last = useRef<{ workspaceId?: string; member: Member } | null>(null);
  if (live) last.current = { workspaceId, member: live };
  if (!memberId) return null;
  if (live) return live;
  return last.current?.member.id === memberId &&
    last.current.workspaceId === workspaceId
    ? last.current.member
    : null;
};
