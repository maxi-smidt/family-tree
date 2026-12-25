import { useTranslation } from "react-i18next";
import { useMemberStore } from "@/hooks/useMemberStore";
import { cn } from "@/lib/utils";

/**
 * Says that a view covers only part of the tree: a large tree is loaded piece
 * by piece, and a section or saved view narrows it down.
 */
export function PartialTreeNotice({ className }: { className?: string }) {
  const { t } = useTranslation(undefined, { keyPrefix: "common" });
  const count = useMemberStore((s) => s.members.length);
  const total = useMemberStore((s) => s.totalMemberCount);
  const windowed = useMemberStore((s) => s.windowed);
  if (!windowed || !total || count >= total) return null;
  return (
    <p className={cn("px-1 text-xs text-muted-foreground", className)}>
      {t("partial-tree", { count, total })}
    </p>
  );
}
