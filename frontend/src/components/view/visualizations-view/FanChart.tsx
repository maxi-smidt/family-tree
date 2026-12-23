import { arc } from "d3-shape";
import { Minus, Plus, Scan } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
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
import { fanLabel } from "./fanLabels";
import type { ChartProps } from "./types";
import { useChartSize } from "./useChartSize";
import { usePersonMark } from "./usePersonMark";

type FanColoring = "branch" | "country" | "age" | "evidence";

const MAX_COUNTRIES = SLOT_COLORS.length;
/** Birth date, birthplace and birth name: what every ancestor should have. */
const KEY_FACTS = ["date_of_birth", "birthplace", "last_name"] as const;
const ageTint = (age: number) => Math.max(4, Math.min(56, (age - 20) * 0.7));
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
  const { ref, width, height: available } = useChartSize();
  const mark = usePersonMark(onSelect);
  const tooltip = useChartTooltip();
  const [mode, setColoring] = useState<FanColoring>("branch");

  const [zoom, setZoom] = useState(1);
  const [hovered, setHovered] = useState<FanCell | null>(null);
  const layout = useMemo(() => fanLayout(graph, focusId, 5), [graph, focusId]);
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
  const coloring =
    (mode === "country" && eventsHidden) ||
    (mode === "evidence" && !evidenceAvailable)
      ? "branch"
      : mode;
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

  useEffect(() => {
    if (coloring !== "country" || eventsHidden) return;
    const places = people.flatMap(({ member }) => member.birthplace || []);
    if (places.length > 0) void resolveLocations(places);
  }, [coloring, people, eventsHidden, resolveLocations]);

  const fillOf = (person: GraphPerson, ring: number): string => {
    switch (coloring) {
      case "branch":
        if (ring === 0) return "var(--primary)";
        return tint(
          branchColor(branches.branchOf(person.id)),
          ring === 1 ? 14 : 49 - ring * 5,
        );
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

  const radius =
    Math.max(12, Math.min(width / 2 - 6, (available - 16) / 1.36)) * zoom;
  const height = Math.ceil(radius * 1.36 + 16);
  const canvasWidth = Math.max(width, Math.ceil(radius * 2 + 12));
  const middle = Math.min(
    radius * 0.36,
    Math.max(28, Math.min(radius * 0.2, 68)),
  );
  const ringWidth = (radius - middle) / layout.rings;
  const maxZoom = 3;
  // Zoom into the middle of the pedigree, keeping native touch scrolling.
  useLayoutEffect(() => {
    const pane = ref.current;
    if (!pane) return;
    pane.scrollLeft = (canvasWidth - width) / 2;
    pane.scrollTop = (pane.scrollHeight - pane.clientHeight) / 2;
  }, [ref, canvasWidth, width, height, available, focusId]);
  const active =
    hovered && layout.cells.includes(hovered)
      ? hovered
      : layout.cells.find(
          (cell) => cell.personId && cell.personId === selectedId,
        );
  // Each pair of adjacent cells has the same child one ring inward.
  const inLine = (cell: FanCell) =>
    !active ||
    active.ring === 0 ||
    (cell.ring <= active.ring
      ? Math.floor(active.index / 2 ** (active.ring - cell.ring)) === cell.index
      : Math.floor(cell.index / 2 ** (cell.ring - active.ring)) ===
        active.index);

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
            onChange={setColoring}
          />
          <div className="flex items-center gap-0.5 rounded-xl border bg-card p-0.5 ml-auto max-sm:mr-auto">
            <Button
              size="icon-sm"
              variant="ghost"
              title={t("fan.zoom-out")}
              aria-label={t("fan.zoom-out")}
              disabled={zoom <= 1}
              onClick={() => setZoom(zoom - 0.5)}
            >
              <Minus />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title={t("fan.fit")}
              aria-label={t("fan.fit")}
              onClick={() => setZoom(1)}
              className="text-xs tabular-nums"
            >
              <Scan />
              {zoom * 100}%
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              title={t("fan.zoom-in")}
              aria-label={t("fan.zoom-in")}
              disabled={zoom >= maxZoom}
              onClick={() => setZoom(zoom + 0.5)}
            >
              <Plus />
            </Button>
          </div>
        </>
      }
      legend={
        coloring === "branch" ? (
          <BranchLegend graph={graph} branches={branches} tintPercent={52} />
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
      <div
        ref={ref}
        className={
          zoom > 1
            ? "ft-plot flex overflow-auto overscroll-contain rounded-xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            : "ft-plot flex"
        }
      >
        <svg
          width={canvasWidth}
          height={height}
          viewBox={`0 0 ${canvasWidth} ${height}`}
          role="group"
          aria-label={t("fan.title")}
          className="m-auto block shrink-0"
        >
          <g transform={`translate(${canvasWidth / 2},${radius + 8})`}>
            {layout.cells.map((cell) => {
              const person = cell.personId
                ? graph.people.get(cell.personId)!
                : null;
              const outer = middle + cell.ring * ringWidth;
              const inner = outer - ringWidth;
              const text = fanLabel(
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
                    fill={fillOf(person!, 0)}
                    stroke="var(--card)"
                    strokeWidth={2}
                  />
                ) : (
                  <path
                    d={cellPath({ ...cell, inner, outer })}
                    fill={person ? fillOf(person, cell.ring) : "var(--muted)"}
                    fillOpacity={person ? 1 : 0.35}
                    // Rings share a colour more often than not, so a line in
                    // the card's colour keeps them apart.
                    stroke={person ? "var(--card)" : "var(--muted-foreground)"}
                    strokeWidth={person ? 1.5 : 1}
                    strokeOpacity={person ? 1 : 0.45}
                    strokeDasharray={person ? undefined : "3 4"}
                  />
                );
              const note =
                person &&
                coloring === "age" &&
                person.birth !== null &&
                person.endKind === "died"
                  ? t("years", {
                      count: Math.floor(person.end! - person.birth),
                    })
                  : person && coloring === "country"
                    ? (countryOf(
                        coords.get(person.member.birthplace ?? "")?.displayName,
                      ) ?? t("fan.unknown-country"))
                    : person && coloring === "evidence"
                      ? t("fan.facts", { count: citedFacts(person) })
                      : null;
              return (
                <g
                  key={`${cell.ring}-${cell.index}`}
                  {...(person
                    ? mark(person, note)
                    : {
                        onPointerMove: (event) => tooltip.show(event, missing),
                      })}
                  opacity={inLine(cell) ? 1 : 0.42}
                  onPointerEnter={() => setHovered(cell)}
                  onPointerLeave={() => {
                    setHovered(null);
                    tooltip.hide();
                  }}
                >
                  {shape}
                  {person && coloring === "branch" && cell.ring > 0 && (
                    <path
                      d={cellPath({
                        ...cell,
                        inner: outer - 3.5,
                        outer: outer - 1,
                      })}
                      fill={branchColor(branches.branchOf(person.id))}
                      opacity={0.75}
                      pointerEvents="none"
                    />
                  )}
                  {text && (
                    <text
                      transform={`translate(${text.x},${text.y}) rotate(${text.rotation})`}
                      textAnchor="middle"
                      fontSize={text.size}
                      className={
                        !person
                          ? "fill-muted-foreground"
                          : coloring === "branch" && cell.ring === 0
                            ? "fill-primary-foreground"
                            : "fill-foreground"
                      }
                      pointerEvents="none"
                    >
                      {text.lines.map((line, i) => (
                        <tspan
                          key={i}
                          x={0}
                          y={
                            (i - (text.lines.length - 1) / 2) *
                              text.lineHeight +
                            text.size * 0.34
                          }
                          fontWeight={/\d{4}/.test(line) ? 500 : 700}
                          fontSize={
                            /\d{4}/.test(line) ? text.size * 0.88 : text.size
                          }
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
