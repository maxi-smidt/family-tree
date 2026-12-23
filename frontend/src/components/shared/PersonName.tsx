import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { openMember } from "@/utils/openMember";

interface PersonNameProps {
  memberId: string;
  /** The full name, for the tooltip. */
  name: string;
  /** What to show instead of the full name. */
  children?: ReactNode;
  className?: string;
}

/** A person's name in running text that opens them in the person panel. */
export function PersonName({
  memberId,
  name,
  children = name,
  className,
}: PersonNameProps) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={cn(
        "cursor-pointer rounded-sm text-left underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-ring",
        className,
      )}
      title={t("common.open-person", { name })}
      onClick={() => openMember(memberId)}
    >
      {children}
    </button>
  );
}
