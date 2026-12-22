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

/** Who is picked, and what can be done with them. Floats above the chart. */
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
      className="sticky bottom-0 z-20 mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card/95 px-3 py-2 shadow-md backdrop-blur"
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
        className="sm:order-last"
        onClick={onClear}
        aria-label={t("clear-selection")}
        title={t("clear-selection")}
      >
        <X />
      </Button>
      <div className="flex flex-wrap gap-2 max-sm:w-full [&>*]:max-sm:flex-1">
        {onFocus && (
          <Button size="sm" onClick={onFocus}>
            <Crosshair />
            {t("focus-here")}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onShowDetails}>
          <UserRound />
          {t("details")}
        </Button>
        <Button variant="outline" size="sm" onClick={onShowInTree}>
          <Network />
          {t("show-in-tree")}
        </Button>
      </div>
    </div>
  );
}
