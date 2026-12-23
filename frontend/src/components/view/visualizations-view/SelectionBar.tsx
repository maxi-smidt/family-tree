import { Crosshair, Network, UserRound, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MemberAvatar } from "@/components/shared/MemberAvatar";
import { Button } from "@/components/ui/button";
import type { GraphPerson } from "@/lib/family-graph/familyGraph";
import { lifeSpan } from "./usePersonMark";

interface SelectionBarProps {
  person: GraphPerson;
  /** Left out when the charts are about this person already. */
  onFocus?: () => void;
  onShowDetails: () => void;
  onShowInTree: () => void;
  onClear: () => void;
}

/** Who is picked, and what can be done with them. The chart makes room for this row. */
export function SelectionBar({
  person,
  onFocus,
  onShowDetails,
  onShowInTree,
  onClear,
}: SelectionBarProps) {
  const { t } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  return (
    <div
      role="region"
      aria-label={t("selection")}
      className="ft-chart-selection mt-2 flex shrink-0 items-center gap-x-2 rounded-xl border bg-card/95 px-2 py-1.5 shadow-sm"
    >
      <MemberAvatar member={person.member} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{person.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          {[lifeSpan(person, t), person.member.birthplace]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        className="order-last"
        onClick={onClear}
        aria-label={t("clear-selection")}
        title={t("clear-selection")}
      >
        <X />
      </Button>
      <div className="flex gap-1 max-md:[&>button]:size-8 max-md:[&>button]:p-0">
        {onFocus && (
          <Button size="sm" onClick={onFocus}>
            <Crosshair />
            <span className="max-md:sr-only">{t("focus-here")}</span>
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onShowDetails}>
          <UserRound />
          <span className="max-md:sr-only">{t("details")}</span>
        </Button>
        <Button variant="outline" size="sm" onClick={onShowInTree}>
          <Network />
          <span className="max-md:sr-only">{t("show-in-tree")}</span>
        </Button>
      </div>
    </div>
  );
}
