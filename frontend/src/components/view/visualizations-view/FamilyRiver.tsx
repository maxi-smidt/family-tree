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
import { useChartWidth } from "./useChartWidth";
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
  const { ref, width } = useChartWidth<HTMLDivElement>();
  const mark = usePersonMark(onSelect);
  const [scope, setScope] = useState<"direct" | "everyone">("direct");
  const [showWars, setShowWars] = useState(true);
  const [hoverYear, setHoverYear] = useState<number | null>(null);

  const layout = useMemo(
    () => riverLayout(graph, focusId, scope),
    [graph, focusId, scope],
  );
  const { rows, people, from, to } = layout;
  const everyone = scope === "everyone";
  const rowHeight = everyone ? 10 : 18;
  const height = rows.length * rowHeight + 24;
  const x = useMemo(
    () => linearScale([from, to], [14, width - 14]),
    [from, to, width],
  );
  const wars = showWars
    ? WORLD_WARS.filter((war) => war.to > from && war.from < to)
    : [];

  const lines = useMemo(() => {
    const tops = new Map(
      rows.map((row, i) => [rowKey(row), 12 + (i + 0.7) * rowHeight]),
    );
    const rowY = (row: RiverRow) => tops.get(rowKey(row));
    const near = selectedId ? closestRelatives(graph, selectedId) : null;
    return people.map((person) => {
      const { d, endX, endY } = riverPath(graph, person, x, rowY);
      const y = rowY({ kind: "person", id: person.id })!;
      const color = branchColor(branches.branchOf(person.id));
      const selected = person.id === selectedId;
      // Start past the bend from the parents' row, but stay inside.
      const labelX = x(person.birth + (person.origin ? 8 : 0));
      const flip = labelX + person.birthName.length * 7.5 > x(to);
      return (
        <g
          key={person.id}
          {...mark(person)}
          opacity={near && !near.has(person.id) ? 0.22 : 1}
        >
          <path d={d} fill="none" stroke="transparent" strokeWidth={10} />
          <path
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={selected ? 5 : everyone ? 2 : 2.6}
            strokeLinecap="round"
          />
          {person.endKind === "died" && (
            <circle cx={endX} cy={endY} r={3} fill={color} />
          )}
          {(!everyone || selected) && (
            <text
              x={flip ? x(to) : labelX}
              y={y - 5}
              textAnchor={flip ? "end" : "start"}
              fontSize={LABEL_SIZE}
              fontWeight={selected ? 750 : 600}
              className="fill-foreground stroke-card"
              strokeWidth={3.5}
              paintOrder="stroke"
            >
              {person.birthName}
            </text>
          )}
        </g>
      );
    });
  }, [
    graph,
    rows,
    people,
    x,
    to,
    rowHeight,
    everyone,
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
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Switch
              checked={showWars}
              onCheckedChange={setShowWars}
              aria-label={t("river.wars")}
            />
            {t("river.wars")}
          </label>
        </>
      }
      legend={<BranchLegend graph={graph} branches={branches} />}
      note={
        layout.undated > 0
          ? t("missing-birth-year", { count: layout.undated })
          : undefined
      }
    >
      <div ref={ref}>
        <div className="sticky top-0 z-10 bg-card pt-1">
          <p className="text-sm">
            {hoverYear === null
              ? t("river.hint")
              : t("river.alive", {
                  count: alive,
                  total: people.length,
                  year: hoverYear,
                })}
          </p>
          <svg
            width={width}
            height={AXIS_HEIGHT}
            aria-hidden="true"
            className="block"
          >
            {ticks.map((year) => (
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
                  x={x(hoverYear) - 22}
                  y={5}
                  width={44}
                  height={20}
                  rx={6}
                  className="fill-foreground"
                />
                <text
                  x={x(hoverYear)}
                  y={19.5}
                  textAnchor="middle"
                  fontSize={LABEL_SIZE}
                  fontWeight={700}
                  className="fill-background tabular-nums"
                >
                  {hoverYear}
                </text>
              </g>
            )}
          </svg>
        </div>
        <svg
          width={width}
          height={height}
          role="group"
          aria-label={t("river.title")}
          className="block"
          onPointerMove={followPointer}
          onPointerLeave={() => setHoverYear(null)}
        >
          {wars.map((war) => (
            <g key={war.id}>
              <rect
                x={x(war.from)}
                width={x(war.to) - x(war.from)}
                height={height}
                className="fill-muted"
              />
              <text
                x={x((war.from + war.to) / 2)}
                y={height - 6}
                textAnchor="middle"
                fontSize={12}
                fontWeight={600}
                className="fill-muted-foreground"
              >
                {war.id === "ww1" ? t("war-ww1") : t("war-ww2")}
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
          {lines}
        </svg>
      </div>
    </ChartFrame>
  );
}
