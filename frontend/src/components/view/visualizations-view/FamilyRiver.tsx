import { useMemo, useState, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import { closestRelatives, isAliveIn } from "@/lib/family-graph/familyGraph";
import {
  riverLayout,
  riverPath,
  type RiverRow,
} from "@/lib/family-graph/riverLayout";
import { linearScale, niceTicks } from "@/lib/family-graph/scales";
import { BranchLegend } from "./BranchLegend";
import { branchColor } from "./chartColors";
import { ChartFrame, ChartOptions } from "./ChartFrame";
import type { ChartProps } from "./types";
import { useChartPages } from "./useChartPages";
import { useChartSize } from "./useChartSize";
import { usePersonMark } from "./usePersonMark";
import { WORLD_WARS } from "./worldWars";

const AXIS_HEIGHT = 30;
const LABEL_SIZE = 13;

const rowKey = (row: RiverRow) => `${row.kind}:${row.id}`;

export function FamilyRiver({
  graph,
  focusId,
  branches,
  selectedId,
  onSelect,
}: ChartProps) {
  const { t } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const { ref, width, height: available, compact } = useChartSize();
  const mark = usePersonMark(onSelect);
  const [scope, setScope] = useState<"direct" | "everyone">("direct");
  const [showWars, setShowWars] = useState(true);
  const [hoverYear, setHoverYear] = useState<number | null>(null);

  const layout = useMemo(
    () => riverLayout(graph, focusId, scope),
    [graph, focusId, scope],
  );
  const { rows, people, from, to } = layout;
  const [names, setNames] = useState<boolean | null>(null);
  const space = available - AXIS_HEIGHT - 40;
  const roomy = names ?? (rows.length * 21 <= space && scope === "direct");
  const focusRow = rows.findIndex(
    (row) => row.kind === "person" && row.id === (selectedId ?? focusId),
  );
  const page = useChartPages(
    rows.length,
    space,
    roomy ? 21 : 3,
    `${focusId}:${scope}:${roomy}:${selectedId ?? ""}`,
    focusRow,
  );
  const rowHeight = page.height / Math.max(1, page.end - page.start);
  const height = page.height + 40;
  const x = useMemo(
    () => linearScale([from, to], [24, width - 24]),
    [from, to, width],
  );
  const wars = showWars
    ? WORLD_WARS.filter((war) => war.to > from && war.from < to)
    : [];

  // Keep the entire layout connected across page boundaries. The SVG clips
  // continuing paths, but only people on this page take keyboard focus.
  const lines = useMemo(() => {
    const tops = new Map(
      rows.map((row, i) => [
        rowKey(row),
        12 + (i - page.start + 0.65) * rowHeight,
      ]),
    );
    const rowY = (row: RiverRow) => tops.get(rowKey(row));
    const near =
      selectedId && people.some((p) => p.id === selectedId)
        ? closestRelatives(graph, selectedId)
        : null;
    const labelled = near ? selectedId : focusId;
    // Keep names above the curves, including lines crossing a partner's row.
    const labels: React.ReactNode[] = [];
    const marks = people.map((person) => {
      const { d, endX, endY } = riverPath(graph, person, x, rowY);
      const y = rowY({ kind: "person", id: person.id })!;
      const color = branchColor(branches.branchOf(person.id));
      const selected = person.id === selectedId;
      // Start past the bend from the parents' row, but stay inside.
      const labelX = x(person.birth + (person.origin ? 8 : 0));
      const limit = Math.max(4, Math.floor((width - 48) / 8.5));
      const name =
        person.birthName.length > limit
          ? person.birthName.slice(0, limit - 1) + "…"
          : person.birthName;
      const flip = labelX + name.length * 8.5 > x(to);
      const birthY =
        (person.origin ? rowY({ kind: "family", id: person.origin }) : null) ??
        y;
      const onPage = y >= 12 && y < 12 + (page.end - page.start) * rowHeight;
      const props = mark(person);
      if (onPage && (roomy || person.id === labelled))
        labels.push(
          <text
            key={person.id}
            aria-hidden="true"
            onPointerMove={props.onPointerMove}
            onPointerLeave={props.onPointerLeave}
            onClick={props.onClick}
            opacity={near && !near.has(person.id) ? 0.3 : 1}
            x={flip ? x(to) : labelX}
            y={y - 6}
            textAnchor={flip ? "end" : "start"}
            fontSize={compact ? 12 : LABEL_SIZE}
            fontWeight={selected || person.id === focusId ? 800 : 600}
            className="cursor-pointer fill-foreground stroke-card"
            strokeWidth={3.5}
            paintOrder="stroke"
          >
            {name}
          </text>,
        );
      return (
        <g
          key={person.id}
          {...props}
          tabIndex={onPage ? props.tabIndex : -1}
          opacity={near && !near.has(person.id) ? 0.22 : 1}
        >
          <path
            d={d}
            fill="none"
            stroke="transparent"
            strokeWidth={Math.max(3, Math.min(10, rowHeight))}
          />
          <path
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={
              selected ? 4.5 : roomy ? 2.8 : Math.min(2, rowHeight * 0.36)
            }
            className="hover:[stroke-width:4.5]"
            strokeLinecap="round"
          />
          {(roomy || selected) && (
            <circle
              cx={x(person.birth)}
              cy={birthY}
              r={3.6}
              fill={color}
              className="stroke-card"
              strokeWidth={1.3}
            />
          )}
          {person.endKind === "died" && (
            <circle
              cx={endX}
              cy={endY}
              r={roomy ? 3.8 : Math.min(2.5, rowHeight * 0.34)}
              className="fill-card"
              stroke={color}
              strokeWidth={Math.min(2, rowHeight * 0.25)}
            />
          )}
        </g>
      );
    });
    return (
      <>
        {marks}
        {labels}
      </>
    );
  }, [
    graph,
    rows,
    people,
    x,
    to,
    rowHeight,
    page.start,
    page.end,
    roomy,
    focusId,
    width,
    compact,
    branches,
    selectedId,
    mark,
  ]);

  const ticks = niceTicks(from, to, Math.max(3, Math.floor(width / 80)));
  const followPointer = (event: PointerEvent<SVGSVGElement>) => {
    const { left } = event.currentTarget.getBoundingClientRect();
    const year = Math.floor(x.invert(event.clientX - left));
    setHoverYear(year >= from && year <= to ? year : null);
  };
  const alive =
    hoverYear === null
      ? 0
      : people.filter((person) => isAliveIn(person, hoverYear)).length;

  const readout =
    hoverYear === null
      ? ""
      : t("river.alive", {
          count: alive,
          total: people.length,
          year: hoverYear,
        });
  const readoutWidth = Math.min(width, readout.length * 7 + 18);
  const readoutX = Math.max(
    readoutWidth / 2,
    Math.min(width - readoutWidth / 2, x(hoverYear ?? from)),
  );

  const shortWars = wars.length > 1 && x(wars[1].from) - x(wars[0].from) < 120;
  const warMargin = shortWars ? 14 : 56;
  return (
    <ChartFrame
      title={t("river.title")}
      description={t("river.description")}
      controls={
        <>
          <ChartOptions
            label={t("river.scope")}
            value={scope}
            options={[
              { value: "direct", label: t("river.direct") },
              { value: "everyone", label: t("river.everyone") },
            ]}
            onChange={setScope}
          />
          <div className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <Switch
                checked={roomy}
                onCheckedChange={setNames}
                aria-label={t("river.names")}
              />
              {t("river.names")}
            </label>
            <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <Switch
                checked={showWars}
                onCheckedChange={setShowWars}
                aria-label={t("river.wars")}
              />
              {t("river.wars")}
            </label>
          </div>
        </>
      }
      legend={
        people.length > 0 && <BranchLegend graph={graph} branches={branches} />
      }
      note={
        layout.undated > 0
          ? t("missing-birth-year", { count: layout.undated })
          : undefined
      }
    >
      <div ref={ref} className="ft-plot">
        {people.length === 0 ? (
          <p className="grid h-full place-items-center text-center text-sm text-muted-foreground">
            {t("river.empty")}
          </p>
        ) : (
          <>
            <svg
              width={width}
              height={AXIS_HEIGHT}
              aria-hidden="true"
              className="block"
            >
              {ticks
                .filter(
                  (tick) =>
                    hoverYear === null ||
                    Math.abs(x(tick) - readoutX) > readoutWidth / 2 + 20,
                )
                .map((year) => (
                  <text
                    key={year}
                    x={x(year)}
                    y={19}
                    textAnchor="middle"
                    fontSize={LABEL_SIZE}
                    className="fill-muted-foreground tabular-nums"
                    fontWeight={500}
                  >
                    {year}
                  </text>
                ))}
              {hoverYear !== null && (
                <g>
                  <rect
                    x={readoutX - readoutWidth / 2}
                    y={5}
                    width={readoutWidth}
                    height={20}
                    rx={6}
                    className="fill-foreground"
                  />
                  <text
                    x={readoutX}
                    y={19.5}
                    textAnchor="middle"
                    fontSize={12}
                    fontWeight={700}
                    className="fill-background tabular-nums"
                  >
                    {readout}
                  </text>
                </g>
              )}
            </svg>
            <svg
              width={width}
              height={height}
              role="group"
              aria-label={t("river.title")}
              aria-description={t("river.hint")}
              className="block"
              onPointerMove={followPointer}
              onPointerDown={followPointer}
              onPointerLeave={() => setHoverYear(null)}
            >
              {wars.map((war) => (
                <g key={war.id}>
                  <rect
                    x={x(Math.max(from, war.from))}
                    width={Math.max(
                      1,
                      x(Math.min(to, war.to)) - x(Math.max(from, war.from)),
                    )}
                    height={height}
                    className="fill-muted"
                  />
                  <text
                    x={Math.max(
                      warMargin,
                      Math.min(
                        width - warMargin,
                        x(
                          (Math.max(from, war.from) + Math.min(to, war.to)) / 2,
                        ),
                      ),
                    )}
                    y={height - 6}
                    textAnchor="middle"
                    fontSize={12}
                    fontWeight={600}
                    className="fill-muted-foreground"
                  >
                    <title>
                      {war.id === "ww1" ? t("war-ww1") : t("war-ww2")}
                    </title>
                    {shortWars
                      ? war.id === "ww1"
                        ? "I"
                        : "II"
                      : war.id === "ww1"
                        ? t("war-ww1")
                        : t("war-ww2")}
                  </text>
                </g>
              ))}
              {ticks.map((year) => (
                <line
                  key={year}
                  x1={x(year)}
                  x2={x(year)}
                  y2={height}
                  className="stroke-border"
                  strokeDasharray="3 4"
                />
              ))}
              {hoverYear !== null && (
                <line
                  x1={x(hoverYear)}
                  x2={x(hoverYear)}
                  y2={height}
                  className="stroke-foreground"
                  strokeDasharray="2 3"
                  strokeOpacity={0.6}
                  pointerEvents="none"
                />
              )}
              <svg width={width} height={height - 22} overflow="hidden">
                {lines}
              </svg>
            </svg>
            {page.controls}
          </>
        )}
      </div>
    </ChartFrame>
  );
}
