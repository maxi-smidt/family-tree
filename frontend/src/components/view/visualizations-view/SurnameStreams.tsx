import { area, curveBasis, curveStepAfter } from "d3-shape";
import { useId, useMemo, useState, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { linearScale, niceTicks } from "@/lib/family-graph/scales";
import {
  smoothCounts,
  surnameStreams,
  type SurnameBand,
} from "@/lib/family-graph/surnameStreams";
import { NEUTRAL_COLOR, SLOT_COLORS, tint } from "./chartColors";
import { ChartFrame, ChartOptions } from "./ChartFrame";
import type { ChartProps } from "./types";
import { useChartSize } from "./useChartSize";

// Separate palette so the four family branches keep their existing colours.
const SURNAME_COLORS = [
  ...SLOT_COLORS,
  "#8857c8",
  "#168fae",
  "#d96237",
  "#839326",
  "#b34e92",
  "#576a98",
  "#967044",
  "#297d73",
];

// Allow an extra row of legend items on narrow displays. Use only width:
// wrapping the legend changes plot height and must not change the cutoff.
function bandCapacity(width: number) {
  return Math.min(
    SURNAME_COLORS.length,
    Math.max(5, 3 + Math.floor(width / 100)),
  );
}

const bandColor = ({ slot }: SurnameBand) =>
  slot === null ? NEUTRAL_COLOR : SURNAME_COLORS[slot];

interface StreamPoint {
  x: number;
  y0: number;
  y1: number;
}

// A wide band can still be too steep for a horizontal name. Check the
// clearance over the entire label rather than just at its centre.
function labelPosition(points: StreamPoint[], text: string) {
  const half = text.length * 4.5 + 6;
  let best = null;
  let clearance = 22;
  const last = points[points.length - 1];
  const stride = Math.max(1, Math.floor(points.length / 300));
  for (let i = 0; i < points.length; i += stride) {
    const point = points[i];
    if (point.x - half < points[0].x || point.x + half > last.x) continue;
    let top = point.y0;
    let bottom = point.y1;
    const side = Math.ceil(half / (points[1].x - points[0].x));
    for (let j = Math.max(0, i - side); j < points.length; j++) {
      const sample = points[j];
      if (sample.x > point.x + half) break;
      top = Math.max(top, sample.y0);
      bottom = Math.min(bottom, sample.y1);
    }
    if (bottom - top > clearance) {
      best = { x: point.x, y: (bottom + top) / 2 };
      clearance = bottom - top;
    }
  }
  return best;
}

export function SurnameStreams({ graph, selectedId, onSelect }: ChartProps) {
  const { t, i18n } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const id = useId();
  const { ref, width, height: available } = useChartSize();
  const [picked, setPicked] = useState<string | null | undefined>();
  const [year, setYear] = useState<number | null>(null);
  const [mode, setMode] = useState<"stream" | "count">("stream");
  const capacity = bandCapacity(width);
  const streams = useMemo(
    () => surnameStreams(graph, capacity),
    [graph, capacity],
  );
  const { years, bands, coverage } = streams;
  const counts = mode === "count";
  const height = Math.max(1, available - 34);
  const from = years[0] ?? 0;
  const to = years[years.length - 1] ?? 0;
  const left = counts ? 36 : 24;
  const x = useMemo(
    () => linearScale([from, to + 1], [left, width - 24]),
    [from, to, width, left],
  );
  const nameOf = (band: SurnameBand) => band.surname ?? t("surnames.other");
  const other = t("surnames.other");

  const { shapes, y, peak } = useMemo(() => {
    const values = bands.map((band) =>
      counts ? band.counts : smoothCounts(band.counts, 5),
    );
    const totals = years.map((_, i) =>
      values.reduce((sum, series) => sum + series[i], 0),
    );
    const peak = Math.max(1, ...totals);
    const y = linearScale([0, peak], [height - 6, 12]);
    const tops = totals.map((total) => (counts ? total : (peak + total) / 2));
    const outline = area<StreamPoint>()
      .x((d) => d.x)
      .y0((d) => d.y0)
      .y1((d) => d.y1)
      .curve(counts ? curveStepAfter : curveBasis);
    const shapes = bands.map((band, b) => {
      const points = years.map((year, i) => {
        const y0 = y(tops[i]);
        tops[i] -= values[b][i];
        return { x: x(year), y0, y1: y(tops[i]) };
      });
      // The final year has a full interval even if it's the only year.
      if (points.length)
        points.push({ ...points[points.length - 1], x: x(to + 1) });
      const label =
        points.length > 1 ? labelPosition(points, band.surname ?? other) : null;
      return { band, path: outline(points) ?? "", label };
    });
    return { shapes, y, peak };
  }, [bands, years, height, x, to, counts, other]);

  const selected = selectedId ? graph.people.get(selectedId) : undefined;
  const active = selected?.birthSurname || picked;
  const highlighted =
    active === undefined
      ? undefined
      : (bands.find((b) => b.surname === active) ??
        bands.find((b) => b.slot === null));
  const toggle = (band: SurnameBand) => {
    if (selected) onSelect(null);
    setPicked(highlighted === band ? undefined : band.surname);
  };
  const featured = highlighted ?? bands.find((b) => b.slot === 0);
  const current = Math.max(
    from,
    Math.min(to, year ?? featured?.peak.year ?? from),
  );
  const index = current - from;
  const living = bands.reduce((sum, b) => sum + b.counts[index], 0);
  const cursor = x(current + 0.5);
  const inspect = (next: number) => setYear(Math.max(from, Math.min(to, next)));
  const moveCursor = (event: PointerEvent<SVGSVGElement>) =>
    inspect(
      Math.floor(
        x.invert(
          event.clientX - event.currentTarget.getBoundingClientRect().left,
        ),
      ),
    );
  const axis = niceTicks(
    from,
    to,
    Math.max(2, Math.floor((width - left) / 80)),
  );
  return (
    <ChartFrame
      title={t("surnames.title")}
      description={t("surnames.description")}
      controls={
        years.length > 0 && (
          <>
            <ChartOptions
              label={t("surnames.mode")}
              value={mode}
              options={[
                { value: "stream", label: t("surnames.stream") },
                { value: "count", label: t("surnames.count") },
              ]}
              onChange={setMode}
            />

            <p className="flex items-baseline gap-2 text-sm font-semibold tabular-nums">
              <span className="text-xl font-bold text-primary">{current}</span>
              {t("surnames.living", { count: living })}
            </p>
            <ul className="flex min-w-0 flex-wrap gap-0.5">
              {bands.map((band) => (
                <li key={band.slot ?? "other"} className="min-w-0 max-w-36">
                  <button
                    type="button"
                    onClick={() => toggle(band)}
                    title={nameOf(band)}
                    aria-pressed={band === highlighted}
                    className="flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-[13px] hover:bg-muted aria-pressed:bg-muted"
                  >
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: bandColor(band) }}
                    />
                    <span className="truncate">{nameOf(band)}</span>
                    <strong
                      className="text-right tabular-nums"
                      style={{
                        minWidth: String(band.peak.count).length + "ch",
                      }}
                    >
                      {band.counts[index]}
                    </strong>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )
      }
      summary={
        featured &&
        t("surnames.summary", {
          count: featured.peak.count,
          name: nameOf(featured),
          year: featured.peak.year,
        })
      }
      note={[
        coverage &&
          t("surnames.coverage", {
            shown: coverage.shown,
            total: coverage.distinct,
            share: (coverage.represented / coverage.total).toLocaleString(
              i18n.language,
              { style: "percent" },
            ),
          }),
        streams.missing > 0 &&
          years.length > 0 &&
          t("surnames.missing", { count: streams.missing }),
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div ref={ref} className="ft-plot">
        {years.length === 0 ? (
          <p className="grid h-full place-items-center text-center text-sm text-muted-foreground">
            {t("surnames.empty")}
          </p>
        ) : (
          <svg
            width={width}
            height={height + 34}
            role="group"
            aria-label={t("surnames.title")}
            className="block touch-pan-y"
            onPointerMove={moveCursor}
            onPointerDown={moveCursor}
          >
            {axis.map((tick) => (
              <g key={tick}>
                <line
                  x1={x(tick)}
                  x2={x(tick)}
                  y2={height}
                  className="stroke-border"
                  strokeDasharray="3 4"
                />
                {Math.abs(cursor - x(tick)) > 43 && (
                  <text
                    x={x(tick)}
                    y={height + 22}
                    textAnchor="middle"
                    fontSize={12}
                    className="fill-muted-foreground tabular-nums"
                  >
                    {tick}
                  </text>
                )}
              </g>
            ))}
            {counts &&
              niceTicks(0, peak, 5).map((tick) => (
                <g key={tick}>
                  <line
                    x1={left}
                    x2={width - 24}
                    y1={y(tick)}
                    y2={y(tick)}
                    className="stroke-border"
                  />
                  <text
                    x={left - 6}
                    y={y(tick) + 4}
                    fontSize={12}
                    textAnchor="end"
                    className="fill-muted-foreground tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              ))}
            {shapes.map(({ band, path }, i) => {
              const color = bandColor(band);
              const gradient = id + "-" + i;
              const muted = !!highlighted && highlighted !== band;
              return (
                <g key={gradient} opacity={muted ? 0.22 : 1}>
                  <defs>
                    <linearGradient id={gradient} x2="0" y2="100%">
                      <stop
                        stopColor={tint(color, band.slot === null ? 34 : 80)}
                      />
                      <stop
                        offset="1"
                        stopColor={tint(color, band.slot === null ? 16 : 54)}
                      />
                    </linearGradient>
                  </defs>
                  <path
                    d={path}
                    fill={`url(#${gradient})`}
                    strokeWidth={1.5}
                    className="cursor-pointer stroke-card outline-none focus-visible:stroke-ring"
                    role="button"
                    tabIndex={0}
                    aria-pressed={band === highlighted}
                    aria-label={nameOf(band)}
                    onClick={() => toggle(band)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      toggle(band);
                    }}
                  />
                </g>
              );
            })}
            <g
              role="slider"
              aria-label={t("year")}
              aria-valuemin={from}
              aria-valuemax={to}
              aria-valuenow={current}
              aria-valuetext={`${current}, ${t("surnames.living", { count: living })}`}
              tabIndex={0}
              transform={`translate(${cursor},0)`}
              className="outline-none focus-visible:[&>rect]:stroke-ring"
              onKeyDown={(event) => {
                const next = {
                  Home: from,
                  End: to,
                  ArrowRight: current + 1,
                  ArrowLeft: current - 1,
                  ArrowUp: current + 1,
                  ArrowDown: current - 1,
                }[event.key];
                if (next === undefined) return;
                event.preventDefault();
                inspect(next);
              }}
            >
              <line
                y1={4}
                y2={height + 4}
                className="stroke-card"
                strokeWidth={3}
                pointerEvents="none"
              />
              <line
                y1={4}
                y2={height + 4}
                className="stroke-foreground"
                strokeWidth={1.3}
                pointerEvents="none"
              />
              <rect
                x={-23}
                y={height + 5}
                width={46}
                height={24}
                rx={6}
                className="fill-foreground"
                strokeWidth={3}
              />
              <text
                y={height + 21}
                textAnchor="middle"
                fontSize={12}
                fontWeight={700}
                className="fill-card tabular-nums"
              >
                {current}
              </text>
            </g>
            {shapes.map(
              ({ band, label }, i) =>
                label &&
                (!highlighted || highlighted === band) && (
                  <text
                    key={i}
                    x={label.x}
                    y={label.y + 5}
                    fontSize={14}
                    textAnchor="middle"
                    fontWeight={800}
                    className="fill-foreground"
                    stroke={tint(bandColor(band), band.slot === null ? 25 : 64)}
                    strokeLinejoin="round"
                    strokeWidth={3}
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {nameOf(band)}
                  </text>
                ),
            )}
          </svg>
        )}
      </div>
    </ChartFrame>
  );
}
