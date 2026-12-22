import { arc } from "d3-shape";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Spinner } from "@/components/ui/spinner";
import {
  useCitationsEnabled,
  useCitationStore,
  useLoadCitations,
} from "@/hooks/useCitationStore";
import { useGeocodeStore } from "@/hooks/useGeocodeStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import type { GraphPerson } from "@/lib/family-graph/familyGraph";
import { fanLayout, type FanCell } from "@/lib/family-graph/fanLayout";
import { BranchLegend } from "./BranchLegend";
import { branchColor, NEUTRAL_COLOR, SLOT_COLORS, tint } from "./chartColors";
import { ChartFrame, ChartOptions, LegendItem } from "./ChartFrame";
import { useChartTooltip } from "./ChartTooltip";
import type { ChartProps } from "./types";
import { useChartWidth } from "./useChartWidth";
import { usePersonMark } from "./usePersonMark";

type FanColoring = "branch" | "country" | "age" | "evidence";

const FONT_SIZE = 13;
const LINE_HEIGHT = 15;
// Manrope's average letter is a little over half as wide as it is tall.
const textWidth = (text: string) => text.length * FONT_SIZE * 0.56;

const MAX_COUNTRIES = SLOT_COLORS.length;
/** Birth date, birthplace and birth name: what every ancestor should have. */
const KEY_FACTS = ["date_of_birth", "birthplace", "last_name"] as const;
const ageTint = (age: number) => Math.max(4, Math.min(80, (age - 20) * 0.75));
const evidenceTint = (facts: number) => 7 + facts * 16;

const cellArc = arc<FanCell & { inner: number; outer: number }>()
  .padAngle(0.008)
  .innerRadius((cell) => cell.inner)
  .outerRadius((cell) => cell.outer)
  .startAngle((cell) => cell.startAngle)
  .endAngle((cell) => cell.endAngle)
  .cornerRadius(4);
const cellPath = (cell: FanCell & { inner: number; outer: number }) =>
  cellArc(cell) ?? undefined;

/**
 * The names and years that fit into a cell, and which way they run: along the
 * ring while it is wide enough, outwards once the cells get narrow.
 */
function cellText(
  cell: FanCell,
  person: GraphPerson | null,
  radius: number,
  ringWidth: number,
) {
  const along = radius * (cell.endAngle - cell.startAngle);
  const outwards = cell.ring > 0 && along < ringWidth * 0.95;
  const room = outwards ? ringWidth - 10 : along - 12;
  const across = outwards ? along : ringWidth;
  if (across < FONT_SIZE + 2) return null;

  let lines: string[];
  if (!person) lines = ["?"];
  else {
    const first = person.member.firstName;
    // Ancestors go by the name they were born with, as in any pedigree.
    const last = person.birthSurname;
    const born = person.birth === null ? "" : `${Math.floor(person.birth)}`;
    const died =
      person.endKind === "died" ? `${Math.floor(person.end!)}` : undefined;
    const years = died ? `${born}–${died}` : born && `* ${born}`;
    if (cell.ring === 0) lines = [first || last];
    else if (outwards) {
      const full = [first, last].filter(Boolean).join(" ");
      if (textWidth(full) <= room) {
        lines = across > 34 ? [full, years] : [full];
      } else lines = across > 32 ? [first, last] : [first || last];
    } else {
      lines = across > 52 ? [first, last, years] : [first, last];
    }
  }
  lines = lines.filter(Boolean);
  const available = cell.ring === 0 ? ringWidth * 1.6 : room;
  if (lines.some((line) => textWidth(line) > available)) return null;

  const angle = (cell.startAngle + cell.endAngle) / 2;
  const degrees = (angle * 180) / Math.PI;
  const rotation =
    cell.ring === 0 ? 0 : outwards ? degrees + (angle < 0 ? 90 : -90) : degrees;
  return {
    lines,
    x: Math.sin(angle) * radius,
    y: -Math.cos(angle) * radius,
    rotation,
  };
}

/** The country a geocoded place is in: the last part of its full name. */
const countryOf = (displayName: string | null | undefined) =>
  displayName?.split(",").pop()?.trim() || null;

export function FanChart({
  graph,
  focusId,
  branches,
  selectedId,
  onSelect,
}: ChartProps) {
  const { t } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const { ref, width, compact } = useChartWidth<HTMLDivElement>();
  const mark = usePersonMark(onSelect);
  const tooltip = useChartTooltip();
  const [coloring, setColoring] = useState<FanColoring>("branch");

  const layout = useMemo(
    () => fanLayout(graph, focusId, compact ? 4 : 5),
    [graph, focusId, compact],
  );
  const people = useMemo(
    () =>
      layout.cells.flatMap((cell) =>
        cell.personId ? [graph.people.get(cell.personId)!] : [],
      ),
    [graph, layout],
  );

  // Countries come from geocoding, which belongs to the Events area.
  const eventsHidden = useWorkspaceStore((s) =>
    (s.selectedTree?.restrictions ?? []).includes("events"),
  );
  const coords = useGeocodeStore((s) => s.coords);
  const geocoding = useGeocodeStore((s) => s.pendingCount > 0);
  const resolveLocations = useGeocodeStore((s) => s.resolveLocations);
  const countries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { member } of people) {
      const country = countryOf(
        coords.get(member.birthplace ?? "")?.displayName,
      );
      if (country) counts.set(country, (counts.get(country) ?? 0) + 1);
    }
    return [...counts]
      .sort(([a, m], [b, n]) => n - m || a.localeCompare(b))
      .map(([country]) => country);
  }, [people, coords]);

  const evidenceAvailable = useCitationsEnabled();
  useLoadCitations(coloring === "evidence");
  const citations = useCitationStore((s) => s.citations);
  const citedFields = useMemo(() => {
    const cited = new Map<string, Set<string>>();
    for (const { memberId, field } of citations) {
      cited.set(memberId, (cited.get(memberId) ?? new Set()).add(field));
    }
    return cited;
  }, [citations]);
  const citedFacts = (person: GraphPerson) => {
    const cited = citedFields.get(person.id);
    return KEY_FACTS.filter((field) => cited?.has(field)).length;
  };

  const pickColoring = (next: FanColoring) => {
    setColoring(next);
    if (next !== "country") return;
    const places = people.flatMap(({ member }) => member.birthplace || []);
    if (places.length > 0) void resolveLocations(places);
  };

  const fillOf = (person: GraphPerson): string => {
    switch (coloring) {
      case "branch":
        return tint(branchColor(branches.branchOf(person.id)), 30);
      case "country": {
        const place = coords.get(person.member.birthplace ?? "");
        const slot = countries.indexOf(countryOf(place?.displayName) ?? "");
        if (slot < 0) return "var(--muted)";
        return tint(SLOT_COLORS[slot] ?? NEUTRAL_COLOR, 30);
      }
      case "age":
        return person.endKind === "died" && person.birth !== null
          ? tint("var(--primary)", ageTint(person.end! - person.birth))
          : "var(--muted)";
      case "evidence":
        return tint("var(--primary)", evidenceTint(citedFacts(person)));
    }
  };

  const height = compact ? width * 0.8 : Math.min(660, width * 0.62);
  const radius = Math.min(width / 2 - 10, (height - 24) / 1.36);
  const middle = Math.max(34, radius * 0.13);
  const ringWidth = (radius - middle) / layout.rings;

  const focus = graph.people.get(focusId)!;
  const options: { value: FanColoring; label: string }[] = [
    { value: "branch", label: t("fan.by-branch") },
    ...(eventsHidden
      ? []
      : [{ value: "country" as const, label: t("fan.by-country") }]),
    { value: "age", label: t("fan.by-age") },
    ...(evidenceAvailable
      ? [{ value: "evidence" as const, label: t("fan.by-evidence") }]
      : []),
  ];

  return (
    <ChartFrame
      title={t("fan.title")}
      description={t("fan.description")}
      controls={
        <>
          {coloring === "country" && geocoding && <Spinner />}
          <ChartOptions
            label={t("color-by")}
            value={coloring}
            options={options}
            onChange={pickColoring}
          />
        </>
      }
      legend={
        coloring === "branch" ? (
          <BranchLegend graph={graph} branches={branches} tintPercent={30} />
        ) : coloring === "country" ? (
          <>
            {countries.slice(0, MAX_COUNTRIES).map((country, slot) => (
              <LegendItem key={country} color={tint(SLOT_COLORS[slot], 30)}>
                {country}
              </LegendItem>
            ))}
            {countries.length > MAX_COUNTRIES && (
              <LegendItem color={tint(NEUTRAL_COLOR, 30)}>
                {t("fan.other-countries")}
              </LegendItem>
            )}
            <LegendItem color="var(--muted)">
              {t("fan.unknown-country")}
            </LegendItem>
          </>
        ) : coloring === "age" ? (
          <>
            {[30, 50, 70, 90].map((age) => (
              <LegendItem
                key={age}
                color={tint("var(--primary)", ageTint(age))}
              >
                {t("years", { count: age })}
              </LegendItem>
            ))}
            <LegendItem color="var(--muted)">{t("fan.no-age")}</LegendItem>
          </>
        ) : (
          KEY_FACTS.map((_, i) => i)
            .concat(KEY_FACTS.length)
            .map((facts) => (
              <LegendItem
                key={facts}
                color={tint("var(--primary)", evidenceTint(facts))}
              >
                {t("fan.facts", { count: facts })}
              </LegendItem>
            ))
        )
      }
      summary={t("fan.summary", {
        count: layout.known,
        possible: layout.possible,
        name: focus.name,
        generations: layout.rings,
      })}
    >
      <div ref={ref}>
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={t("fan.title")}
          className="block"
        >
          <g transform={`translate(${width / 2},${radius + 12})`}>
            {layout.cells.map((cell) => {
              const person = cell.personId
                ? graph.people.get(cell.personId)!
                : null;
              const outer = middle + cell.ring * ringWidth;
              const inner = outer - ringWidth;
              const text = cellText(
                cell,
                person,
                cell.ring === 0 ? 0 : (inner + outer) / 2,
                cell.ring === 0 ? middle : ringWidth,
              );
              const child = cell.childId
                ? graph.people.get(cell.childId)!
                : null;
              const missing = child
                ? cell.index % 2 === 0
                  ? t("fan.missing-father", { name: child.name })
                  : t("fan.missing-mother", { name: child.name })
                : "";
              const shape =
                cell.ring === 0 ? (
                  <circle
                    r={middle - 3}
                    fill={fillOf(person!)}
                    stroke="var(--border)"
                  />
                ) : (
                  <path
                    d={cellPath({ ...cell, inner, outer })}
                    fill={person ? fillOf(person) : "transparent"}
                    // Rings share a colour more often than not, so a line in
                    // the card's colour keeps them apart.
                    stroke={person ? "var(--card)" : "var(--muted-foreground)"}
                    strokeWidth={person ? 1.5 : 1}
                    strokeOpacity={person ? 1 : 0.6}
                    strokeDasharray={person ? undefined : "3 4"}
                  />
                );
              return (
                <g
                  key={`${cell.ring}-${cell.index}`}
                  {...(person
                    ? mark(person)
                    : {
                        onPointerMove: (event) => tooltip.show(event, missing),
                        onPointerLeave: tooltip.hide,
                      })}
                >
                  {shape}
                  {text && (
                    <text
                      transform={`translate(${text.x},${text.y}) rotate(${text.rotation})`}
                      textAnchor="middle"
                      fontSize={FONT_SIZE}
                      className={
                        person ? "fill-foreground" : "fill-muted-foreground"
                      }
                      pointerEvents="none"
                    >
                      {text.lines.map((line, i) => (
                        <tspan
                          key={i}
                          x={0}
                          y={
                            (i - (text.lines.length - 1) / 2) * LINE_HEIGHT +
                            4.5
                          }
                          fontWeight={/\d{4}/.test(line) ? 450 : 650}
                        >
                          {line}
                        </tspan>
                      ))}
                    </text>
                  )}
                </g>
              );
            })}
            {/* Last, so that no neighbour covers part of the outline. */}
            <g
              fill="none"
              stroke="var(--foreground)"
              strokeWidth={3}
              pointerEvents="none"
            >
              {layout.cells
                .filter((cell) => cell.personId && cell.personId === selectedId)
                .map((cell) => {
                  const outer = middle + cell.ring * ringWidth;
                  const inner = outer - ringWidth;
                  return cell.ring === 0 ? (
                    <circle key="focus" r={middle - 3} />
                  ) : (
                    <path
                      key={`${cell.ring}-${cell.index}`}
                      d={cellPath({ ...cell, inner, outer })}
                    />
                  );
                })}
            </g>
          </g>
        </svg>
      </div>
    </ChartFrame>
  );
}
