import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  generationStats,
  type GenerationMeasure,
} from "@/lib/family-graph/generationStats";
import { linearScale, niceTicks } from "@/lib/family-graph/scales";
import { ChartFrame, ChartOptions } from "./ChartFrame";
import type { ChartProps } from "./types";
import { useChartWidth } from "./useChartWidth";
import { usePersonMark } from "./usePersonMark";

const ROW_HEIGHT = 104;
const AXIS_HEIGHT = 32;
/** Dots may stack this far from the row's middle. */
const MAX_STACK = 30;
/** Room for one dot, roomiest first. Large families get smaller dots. */
const DOT_SIZES = [12, 9, 7, 5];

/**
 * Moves dots that would cover each other up and down, nearest first. `null`
 * when they don't all fit into the row at this size.
 */
function stackDots(xs: number[], size: number): number[] | null {
  const step = size / 2;
  const steps = Math.floor(MAX_STACK / step) * 2;
  const placed: { x: number; y: number }[] = [];
  for (const x of xs) {
    const y = Array.from(
      { length: steps + 1 },
      (_, i) => (i % 2 === 1 ? 1 : -1) * Math.ceil(i / 2) * step,
    ).find((y) =>
      placed.every((dot) => Math.hypot(dot.x - x, dot.y - y) >= size),
    );
    if (y === undefined) return null;
    placed.push({ x, y });
  }
  return placed.map(({ y }) => y);
}

export function GenerationsCompared({
  graph,
  focusId,
  selectedId,
  onSelect,
}: ChartProps) {
  const { t, i18n } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const { ref, width, compact } = useChartWidth<HTMLDivElement>();
  const mark = usePersonMark(onSelect);
  const [measure, setMeasure] = useState<GenerationMeasure>("age-at-death");
  const rows = useMemo(
    () => generationStats(graph, focusId, measure),
    [graph, focusId, measure],
  );

  const values = rows.flatMap((row) => row.values.map((v) => v.value));
  const labelWidth = compact ? 96 : 170;
  const min = measure === "age-at-first-child" ? Math.min(15, ...values) : 0;
  const max = Math.max(...values, 1) + (measure === "children" ? 0.5 : 3);
  const x = linearScale([min, max], [labelWidth, width - 24]);
  const ticks = niceTicks(min, max, compact ? 5 : 10);
  const columns = rows.map((row) => row.values.map(({ value }) => x(value)));
  const dotSize =
    DOT_SIZES.find((size) => columns.every((xs) => stackDots(xs, size))) ??
    DOT_SIZES[DOT_SIZES.length - 1];
  const dotRadius = dotSize / 2 - 0.5;
  const height = rows.length * ROW_HEIGHT + AXIS_HEIGHT + 10;
  const unit = (value: number) =>
    measure === "children"
      ? t("children", { count: value })
      : t("years", { count: value });

  const format = (value: number) => value.toLocaleString(i18n.language);

  const first = rows[0];
  const last = rows[rows.length - 1];
  const summary =
    !first || !last || first === last
      ? undefined
      : measure === "age-at-death"
        ? t("generations.summary-death", {
            first: format(first.median),
            last: format(last.median),
          })
        : measure === "age-at-first-child"
          ? t("generations.summary-first-child", {
              first: format(first.median),
              last: format(last.median),
            })
          : t("generations.summary-children", {
              first: format(first.median),
              last: format(last.median),
            });

  return (
    <ChartFrame
      title={t("generations.title")}
      description={t("generations.description")}
      controls={
        <ChartOptions
          label={t("generations.measure")}
          value={measure}
          options={[
            { value: "age-at-death", label: t("generations.age-at-death") },
            {
              value: "age-at-first-child",
              label: t("generations.age-at-first-child"),
            },
            { value: "children", label: t("generations.children") },
          ]}
          onChange={setMeasure}
        />
      }
      summary={summary}
      note={
        measure === "age-at-death"
          ? t("generations.note-death")
          : measure === "age-at-first-child"
            ? t("generations.note-first-child")
            : t("generations.note-children")
      }
    >
      <div ref={ref}>
        {rows.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            {t("generations.empty")}
          </p>
        ) : (
          <svg
            width={width}
            height={height}
            role="group"
            aria-label={t("generations.title")}
            className="block"
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={x(tick)}
                  x2={x(tick)}
                  y1={10}
                  y2={height - AXIS_HEIGHT}
                  className="stroke-border"
                />
                <text
                  x={x(tick)}
                  y={height - 12}
                  textAnchor="middle"
                  fontSize={13}
                  className="fill-muted-foreground tabular-nums"
                >
                  {tick}
                </text>
              </g>
            ))}
            {rows.map((row, i) => {
              const y = 10 + (i + 0.5) * ROW_HEIGHT;
              const xs = columns[i];
              const offsets = stackDots(xs, dotSize);
              const born =
                row.bornFrom === null
                  ? ""
                  : row.bornFrom === row.bornTo
                    ? `${row.bornFrom}`
                    : `${row.bornFrom}–${row.bornTo}`;
              return (
                <g key={row.number}>
                  <text
                    y={y - 2}
                    fontSize={compact ? 13 : 15}
                    fontWeight={700}
                    className="fill-foreground"
                  >
                    {compact
                      ? t("generations.row-short", { number: row.number })
                      : t("generations.row", { number: row.number })}
                  </text>
                  {born && (
                    <text
                      y={y + 16}
                      fontSize={compact ? 12 : 13}
                      className="fill-muted-foreground tabular-nums"
                    >
                      {compact ? born : t("born-years", { years: born })}
                    </text>
                  )}
                  <line
                    x1={x(row.median)}
                    x2={x(row.median)}
                    y1={y - 38}
                    y2={y + 38}
                    className="stroke-foreground"
                    strokeWidth={2.5}
                  />
                  {row.values.map(({ person, value }, dot) => (
                    <g key={person.id} {...mark(person, unit(value))}>
                      <circle
                        cx={xs[dot]}
                        cy={y + (offsets?.[dot] ?? 0)}
                        r={
                          person.id === selectedId ? dotRadius + 2.5 : dotRadius
                        }
                        className={
                          person.id === selectedId
                            ? "fill-foreground stroke-card"
                            : "fill-primary stroke-card"
                        }
                        strokeWidth={1.5}
                      />
                    </g>
                  ))}
                  <text
                    x={x(row.median)}
                    y={y - 42}
                    textAnchor="middle"
                    fontSize={14}
                    fontWeight={750}
                    className="fill-foreground stroke-card tabular-nums"
                    strokeWidth={4}
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {format(row.median)}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </ChartFrame>
  );
}
