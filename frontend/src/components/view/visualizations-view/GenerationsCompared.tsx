import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  generationStats,
  type GenerationMeasure,
} from "@/lib/family-graph/generationStats";
import { linearScale, niceTicks } from "@/lib/family-graph/scales";
import { ChartFrame, ChartOptions } from "./ChartFrame";
import { dotPlot } from "./dotPlot";
import type { ChartProps } from "./types";
import { useChartPages } from "./useChartPages";
import { useChartSize } from "./useChartSize";
import { usePersonMark } from "./usePersonMark";

const AXIS_HEIGHT = 34;

export function GenerationsCompared({
  graph,
  focusId,
  selectedId,
  onSelect,
}: ChartProps) {
  const { t, i18n } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const { ref, width, height: available, compact } = useChartSize();
  const mark = usePersonMark(onSelect);
  const [measure, setMeasure] = useState<GenerationMeasure>("age-at-death");
  const rows = useMemo(
    () => generationStats(graph, focusId, measure),
    [graph, focusId, measure],
  );

  const values = rows.flatMap((row) => row.values.map((v) => v.value));
  const pad = measure === "children" ? 1 : 4;
  const min = Math.max(0, (values.length ? Math.min(...values) : 0) - pad);
  const max = Math.max(...values, 1) + pad;
  const left = compact ? 91 : 165;
  const right = width - (compact ? 69 : 110);
  const x = linearScale([min, max], [left, right]);
  const ticks = niceTicks(
    min,
    max,
    Math.max(3, Math.floor((right - left) / (compact ? 36 : 58))),
  );
  const page = useChartPages(
    rows.length,
    available - AXIS_HEIGHT,
    62,
    `${focusId}:${measure}`,
  );
  const height = AXIS_HEIGHT + page.height;
  const visible = rows.slice(page.start, page.end).map((row) => {
    const xs = row.values.map(({ value }) => x(value));
    return { ...dotPlot(xs), row, xs };
  });
  // Spend extra height on stacks of coincident values while reserving
  // enough room in every row for its generation label and sample size.
  const base = Math.min(62, page.height / Math.max(1, visible.length));
  const space = page.height - base * visible.length;
  const weight = visible.reduce((sum, row) => sum + row.height - base, 0);
  let top = AXIS_HEIGHT;
  const plots = visible.map((plot) => {
    const h = base + (space * (plot.height - base)) / weight;
    const y = top + h / 2;
    top += h;
    const scale = Math.min(1, Math.max(1, h - 4) / plot.height);
    return {
      ...plot,
      y,
      height: h,
      radius: plot.radius * scale,
      offsets: plot.offsets.map((v) => v * scale),
    };
  });
  const medianX = width - (compact ? 25 : 42);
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
      <div ref={ref} className="ft-plot">
        {rows.length === 0 ? (
          <p className="grid h-full place-items-center text-center text-sm text-muted-foreground">
            {t("generations.empty")}
          </p>
        ) : (
          <>
            <svg
              width={width}
              height={height}
              role="group"
              aria-label={t("generations.title")}
              className="block"
            >
              <g
                fontSize={12}
                fontWeight={650}
                className="fill-muted-foreground tabular-nums"
                textAnchor="middle"
              >
                <text x={medianX} y={20}>
                  {t("generations.median")}
                </text>
                {ticks.map((tick) => (
                  <g key={tick}>
                    <text x={x(tick)} y={20}>
                      {tick}
                    </text>
                    <line
                      x1={x(tick)}
                      x2={x(tick)}
                      y1={AXIS_HEIGHT}
                      y2={height}
                      className="stroke-border"
                      strokeDasharray="3 4"
                    />
                  </g>
                ))}
              </g>
              {plots.map(
                ({ row, y, height: rowHeight, xs, radius, offsets }) => {
                  const born =
                    row.bornFrom === null
                      ? ""
                      : row.bornFrom === row.bornTo
                        ? String(row.bornFrom)
                        : `${row.bornFrom}–${row.bornTo}`;
                  const rowName = compact
                    ? t("generations.row-short", { number: row.number })
                    : t("generations.row", { number: row.number });
                  const sample = t("generations.people", {
                    count: row.values.length,
                  });
                  return (
                    <g
                      key={row.number}
                      role="group"
                      aria-label={`${rowName}, ${sample}, ${t("generations.median")} ${format(row.median)}`}
                      className="group/row"
                    >
                      <rect
                        x={0}
                        y={y - rowHeight / 2}
                        width={width}
                        height={rowHeight}
                        className="fill-transparent group-hover/row:fill-muted/40"
                      />
                      <line
                        y1={y - rowHeight / 2}
                        y2={y - rowHeight / 2}
                        x2={width}
                        className="stroke-border"
                      />
                      <text
                        x={2}
                        y={y - 12}
                        fontSize={compact ? 13 : 15}
                        fontWeight={750}
                        className="fill-foreground"
                      >
                        {rowName}
                      </text>
                      <g
                        className="fill-muted-foreground tabular-nums"
                        fontSize={compact ? 11 : 13}
                      >
                        {born && (
                          <text x={2} y={y + 5}>
                            {compact ? born : t("born-years", { years: born })}
                          </text>
                        )}
                        <text x={2} y={y + (born ? 22 : 6)}>
                          {sample}
                        </text>
                      </g>
                      <line
                        x1={xs[0]}
                        x2={xs[xs.length - 1]}
                        y1={y}
                        y2={y}
                        strokeWidth={4}
                        className="stroke-primary/20"
                      />
                      <line
                        x1={x(row.median)}
                        x2={x(row.median)}
                        y1={y - rowHeight / 2 + 12}
                        y2={y + rowHeight / 2 - 12}
                        className="stroke-foreground"
                        strokeWidth={2}
                        strokeLinecap="round"
                      />
                      <rect
                        x={medianX - 23}
                        y={y - 15}
                        width={46}
                        height={30}
                        rx={8}
                        className="fill-primary-soft"
                      />
                      <text
                        x={medianX}
                        y={y + 5}
                        textAnchor="middle"
                        fontSize={14}
                        fontWeight={800}
                        className="fill-primary tabular-nums"
                      >
                        {format(row.median)}
                      </text>
                      {row.values.map(({ person, value }, dot) => (
                        <g key={person.id} {...mark(person, unit(value))}>
                          <circle
                            cx={xs[dot]}
                            cy={y + offsets[dot]}
                            r={radius}
                            className={
                              person.id === selectedId
                                ? "fill-foreground stroke-foreground"
                                : "fill-primary stroke-card hover:fill-viz-b"
                            }
                            strokeWidth={Math.min(1.3, radius * 0.35)}
                          />
                        </g>
                      ))}
                    </g>
                  );
                },
              )}
            </svg>
            {page.controls}
          </>
        )}
      </div>
    </ChartFrame>
  );
}
