import { area, curveBasis } from "d3-shape";
import { useMemo, useState, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { linearScale, niceTicks } from "@/lib/family-graph/scales";
import {
  smoothCounts,
  surnameStreams,
  type SurnameBand,
} from "@/lib/family-graph/surnameStreams";
import { NEUTRAL_COLOR, SLOT_COLORS, tint } from "./chartColors";
import { ChartFrame, LegendItem } from "./ChartFrame";
import type { ChartProps } from "./types";
import { useChartWidth } from "./useChartWidth";

/** Years averaged on each side of a year. */
const SMOOTHING = 5;
/** One point per this many years is plenty for a smooth outline. */
const POINT_EVERY = 3;
const AXIS_HEIGHT = 28;
const MIN_LABEL_HEIGHT = 22;

const bandColor = ({ slot }: SurnameBand) =>
  slot === null ? tint(NEUTRAL_COLOR, 28) : tint(SLOT_COLORS[slot], 72);

interface StreamPoint {
  x: number;
  y0: number;
  y1: number;
}

const outline = area<StreamPoint>()
  .x((point) => point.x)
  .y0((point) => point.y0)
  .y1((point) => point.y1)
  .curve(curveBasis);

export function SurnameStreams({ graph, selectedId }: ChartProps) {
  const { t } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const { ref, width, compact } = useChartWidth<HTMLDivElement>();
  const [picked, setPicked] = useState<string | null>(null);
  const [hoverYear, setHoverYear] = useState<number | null>(null);
  const streams = useMemo(() => surnameStreams(graph), [graph]);
  const { years, bands } = streams;

  const height = compact ? 340 : 440;
  const from = years[0] ?? 0;
  const to = years[years.length - 1] ?? 0;
  const x = useMemo(
    () => linearScale([from, to], [12, width - 12]),
    [from, to, width],
  );

  const shapes = useMemo(() => {
    const smoothed = bands.map((band) => smoothCounts(band.counts, SMOOTHING));
    const totals = years.map((_, i) =>
      smoothed.reduce((sum, counts) => sum + counts[i], 0),
    );
    const plot = height - AXIS_HEIGHT;
    const perPerson = (plot - 24) / Math.max(1, ...totals);
    const samples = years
      .map((_, i) => i)
      .filter((i) => i % POINT_EVERY === 0 || i === years.length - 1);
    // Stacked around a middle line, so the whole breathes with the family.
    const tops = totals.map((total) => plot / 2 - (total * perPerson) / 2);
    return bands.map((band, b) => {
      const points = samples.map((i): StreamPoint => {
        const y0 = tops[i];
        const y1 = y0 + smoothed[b][i] * perPerson;
        tops[i] = y1;
        return { x: x(years[i]), y0, y1 };
      });
      // Label the band where it is widest, away from the edges.
      const inner = points.filter(
        (point) => point.x > 60 && point.x < width - 60,
      );
      const widest = inner.reduce<StreamPoint | null>(
        (best, point) =>
          !best || point.y1 - point.y0 > best.y1 - best.y0 ? point : best,
        null,
      );
      return { band, path: outline(points) ?? "", widest };
    });
  }, [bands, years, height, width, x]);

  const nameOf = (band: SurnameBand) => band.surname ?? t("surnames.other");
  const named = bands.some((band) => band.surname === null)
    ? bands.filter((band) => band.surname !== null)
    : bands;
  const selected = selectedId ? graph.people.get(selectedId) : undefined;
  const highlighted = selected
    ? (bands.find((band) => band.surname === selected.birthSurname) ??
      bands.find((band) => band.surname === null))
    : bands.find((band) => nameOf(band) === picked);
  const index = hoverYear === null ? -1 : years.indexOf(hoverYear);
  const largest = bands.find((band) => band.slot === 0);
  const toggle = (band: SurnameBand) =>
    setPicked(picked === nameOf(band) ? null : nameOf(band));

  return (
    <ChartFrame
      title={t("surnames.title")}
      description={t("surnames.description")}
      legend={[...named]
        .sort((a, b) => a.slot! - b.slot!)
        .concat(bands.filter((band) => band.surname === null))
        .map((band) => (
          <LegendItem key={nameOf(band)} color={bandColor(band)}>
            {nameOf(band)}
          </LegendItem>
        ))}
      summary={
        index >= 0
          ? `${hoverYear}: ${bands
              .filter((band) => band.counts[index] > 0)
              .sort((a, b) => b.counts[index] - a.counts[index])
              .map((band) => `${nameOf(band)} ${band.counts[index]}`)
              .join(", ")}`
          : largest
            ? t("surnames.summary", {
                count: largest.peak.count,
                name: nameOf(largest),
                year: largest.peak.year,
              })
            : undefined
      }
      note={
        streams.missing > 0
          ? t("missing-birth-year", { count: streams.missing })
          : undefined
      }
    >
      <div ref={ref}>
        <svg
          width={width}
          height={height}
          role="group"
          aria-label={t("surnames.title")}
          className="block"
          onPointerMove={(event: PointerEvent<SVGSVGElement>) => {
            const { left } = event.currentTarget.getBoundingClientRect();
            const year = Math.round(x.invert(event.clientX - left));
            setHoverYear(year >= from && year <= to ? year : null);
          }}
          onPointerLeave={() => setHoverYear(null)}
        >
          {niceTicks(from, to, Math.max(3, Math.floor(width / 80))).map(
            (year) => (
              <g key={year}>
                <line
                  x1={x(year)}
                  x2={x(year)}
                  y2={height - AXIS_HEIGHT}
                  className="stroke-border"
                />
                <text
                  x={x(year)}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize={13}
                  className="fill-muted-foreground tabular-nums"
                >
                  {year}
                </text>
              </g>
            ),
          )}
          {shapes.map(({ band, path }) => (
            <path
              key={nameOf(band)}
              d={path}
              fill={bandColor(band)}
              className="cursor-pointer stroke-card outline-none focus-visible:stroke-ring"
              strokeWidth={2}
              opacity={highlighted && highlighted !== band ? 0.3 : 1}
              role="button"
              tabIndex={0}
              aria-pressed={highlighted === band}
              aria-label={nameOf(band)}
              onClick={() => toggle(band)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                toggle(band);
              }}
            />
          ))}
          {shapes.map(
            ({ band, widest }) =>
              widest &&
              widest.y1 - widest.y0 > MIN_LABEL_HEIGHT && (
                <text
                  key={nameOf(band)}
                  x={widest.x}
                  y={(widest.y0 + widest.y1) / 2 + 5}
                  textAnchor="middle"
                  fontSize={16}
                  fontWeight={750}
                  className="fill-foreground"
                  stroke={
                    band.slot === null
                      ? tint(NEUTRAL_COLOR, 12)
                      : tint(SLOT_COLORS[band.slot], 28)
                  }
                  strokeWidth={5}
                  paintOrder="stroke"
                  pointerEvents="none"
                >
                  {nameOf(band)}
                </text>
              ),
          )}
          {hoverYear !== null && (
            <line
              x1={x(hoverYear)}
              x2={x(hoverYear)}
              y2={height - AXIS_HEIGHT}
              className="stroke-foreground"
              strokeDasharray="2 3"
              pointerEvents="none"
            />
          )}
        </svg>
      </div>
    </ChartFrame>
  );
}
