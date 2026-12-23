import { ReactNode, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Member } from "@/types/member";
import {
  RELATIVE_KINDS,
  relativeBlocker,
  type RelativeKind,
} from "@/utils/relatives";

interface AddRelativeMenuProps {
  member: Pick<Member, "parents">;
  onAdd: (kind: RelativeKind) => void;
  side?: "top" | "bottom";
  /** The button that opens the menu. */
  children: ReactNode;
}

/** Choose how the person to add is related to `member`. */
export function AddRelativeMenu({
  member,
  onAdd,
  side,
  children,
}: AddRelativeMenuProps) {
  const { t } = useTranslation(undefined, {
    keyPrefix: "tree-view.add-relative",
  });

  // An open menu holds the focus, so the form that a choice opens has to wait
  // until the menu has closed.
  const chosenKind = useRef<RelativeKind | null>(null);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side={side}
        onCloseAutoFocus={(event) => {
          const kind = chosenKind.current;
          if (!kind) return;
          chosenKind.current = null;
          event.preventDefault();
          onAdd(kind);
        }}
      >
        {RELATIVE_KINDS.map((kind) => {
          const blocker = relativeBlocker(kind, member);
          return (
            <DropdownMenuItem
              key={kind}
              disabled={blocker !== null}
              onSelect={() => {
                chosenKind.current = kind;
              }}
            >
              <div>
                {t(kind)}
                {blocker && <p className="text-xs">{t(blocker)}</p>}
              </div>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
