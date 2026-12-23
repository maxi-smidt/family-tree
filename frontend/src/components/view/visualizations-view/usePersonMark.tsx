import {
  useCallback,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { useTranslation } from "react-i18next";
import type { GraphPerson } from "@/lib/family-graph/familyGraph";
import { getYear } from "@/utils/dateUtils";
import { birthNameContext } from "@/utils/memberUtils";
import type { Translate } from "@/i18n/types";
import { useChartTooltip } from "./ChartTooltip";

/** "1921 – 1994", "born 1952", or "† 1994" when only that is known. */
export function lifeSpan(person: GraphPerson, t: Translate): string {
  const born = getYear(person.member.date.birth);
  const died = getYear(person.member.date.death);
  if (born && died) return `${born} – ${died}`;
  if (born) return t("born-year", { year: born });
  if (died) return `† ${died}`;
  return t("no-dates");
}

export function PersonTooltip({
  person,
  note,
}: {
  person: GraphPerson;
  /** An extra line, e.g. how they are related to someone. */
  note?: string | null;
}) {
  const { t, i18n } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const { maidenName, lastName } = person.member;
  return (
    <>
      <p className="font-semibold">{person.name}</p>
      {maidenName && maidenName !== lastName && (
        <p className="text-muted-foreground">
          {i18n.t("common.nee", {
            name: maidenName,
            context: birthNameContext(person.gender),
          })}
        </p>
      )}
      <p className="text-muted-foreground">
        {[lifeSpan(person, t), person.member.birthplace]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {note && <p className="text-muted-foreground">{note}</p>}
    </>
  );
}

/**
 * Props that make an SVG element stand for a person: it can be hovered,
 * reached with the keyboard, and picked.
 */
export function usePersonMark(onSelect: (id: string) => void) {
  const tooltip = useChartTooltip();
  return useCallback(
    (person: GraphPerson, note?: string | null) => ({
      role: "button",
      tabIndex: 0,
      "aria-label": note ? `${person.name}, ${note}` : person.name,
      className:
        "cursor-pointer outline-none focus-visible:[filter:drop-shadow(0_0_2px_var(--ring))_drop-shadow(0_0_2px_var(--ring))]",
      onFocus: (event: FocusEvent<SVGElement>) => {
        if (!event.currentTarget.matches(":focus-visible")) return;
        const box = event.currentTarget.getBoundingClientRect();
        tooltip.show(
          { clientX: box.left + box.width / 2, clientY: box.top },
          <PersonTooltip person={person} note={note} />,
        );
      },
      onBlur: tooltip.hide,
      onClick: () => {
        tooltip.hide();
        onSelect(person.id);
      },
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key === "Escape") tooltip.hide();
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        tooltip.hide();
        onSelect(person.id);
      },
      onPointerMove: (event: PointerEvent) =>
        tooltip.show(event, <PersonTooltip person={person} note={note} />),
      onPointerLeave: tooltip.hide,
    }),
    [onSelect, tooltip],
  );
}
