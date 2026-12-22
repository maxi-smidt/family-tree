import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { Simulation } from "d3-force";
import { useTranslation } from "react-i18next";
import { closestRelatives } from "@/lib/family-graph/familyGraph";
import { BranchLegend } from "./BranchLegend";
import { ChartFrame } from "./ChartFrame";
import { useChartTooltip } from "./ChartTooltip";
import { buildGalaxy, settleGalaxy, type GalaxyStar } from "./galaxyLayout";
import type { ChartProps } from "./types";
import { useChartWidth } from "./useChartWidth";
import { usePlayback } from "./usePlayback";
import { PersonTooltip } from "./usePersonMark";
import { YearPlayer } from "./YearPlayer";

// The night sky stays dark in both themes, so its colours are fixed: the
// dark theme's steps of the visualization palette.
const SKY = "#12110f";
const STAR_COLORS = {
  a: "#4f8fe8",
  b: "#d07a2a",
  c: "#2aa889",
  d: "#b84590",
  joined: "#bdb5a8",
};
const BACKDROP = Array.from({ length: 140 }, (_, i) => ({
  // Two irrational steps scatter points evenly without any randomness.
  x: (i * 0.754877) % 1,
  y: (i * 0.569841) % 1,
  radius: 0.5 + ((i * 0.37) % 1) * 0.9,
  opacity: 0.1 + ((i * 0.61) % 1) * 0.3,
}));
const YEARS_PER_SECOND = 28;
/** A press that moves less than this is a click, not a drag. */
const DRAG_THRESHOLD = 5;

export function RelationshipGalaxy({
  graph,
  focusId,
  branches,
  selectedId,
  onSelect,
}: ChartProps) {
  const { t } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const tooltip = useChartTooltip();
  const { ref, width, compact } = useChartWidth<HTMLDivElement>();
  const height = Math.round(
    compact ? width * 1.15 : Math.min(680, width * 0.62),
  );
  const canvas = useRef<HTMLCanvasElement>(null);

  const galaxy = useMemo(() => buildGalaxy(graph, branches), [graph, branches]);
  const now = Math.floor(graph.now);
  const from = useMemo(() => {
    const births = galaxy.stars.flatMap(({ person }) => person.birth ?? []);
    return Math.min(now - 1, ...births.map(Math.floor));
  }, [galaxy, now]);
  const [year, setYear] = useState(now);
  const shownYear = Math.max(from, Math.min(now, Math.floor(year)));
  const playback = usePlayback({
    value: year,
    onChange: setYear,
    min: from,
    max: now,
    yearsPerSecond: YEARS_PER_SECOND,
  });

  // The simulation and what the pointer holds live outside React: they
  // change on every frame.
  const engine = useRef<{
    simulation: Simulation<GalaxyStar, undefined>;
    scale: number;
  } | null>(null);
  const draw = useRef<() => void>(() => {});

  useEffect(() => {
    const { simulation, scale } = settleGalaxy(galaxy, width, height);
    engine.current = { simulation, scale };
    simulation.on("tick", () => draw.current());
    // Large families didn't finish settling; let them do so on screen.
    if (simulation.alpha() > 0.05) simulation.restart();
    return () => {
      simulation.stop();
      engine.current = null;
    };
  }, [galaxy, width, height]);

  const born = (star: GalaxyStar) =>
    star.person.birth === null || Math.floor(star.person.birth) <= shownYear;

  useEffect(() => {
    const near = selectedId ? closestRelatives(graph, selectedId) : null;
    draw.current = () => {
      const context = canvas.current?.getContext("2d");
      if (!context || !engine.current) return;
      const { scale } = engine.current;
      const ratio = canvas.current!.width / width;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.globalAlpha = 1;
      context.fillStyle = SKY;
      context.fillRect(0, 0, width, height);
      context.fillStyle = "#fff";
      for (const dot of BACKDROP) {
        context.globalAlpha = dot.opacity;
        context.beginPath();
        context.arc(dot.x * width, dot.y * height, dot.radius, 0, 7);
        context.fill();
      }
      for (const star of galaxy.stars) {
        star.x = Math.max(14, Math.min(width - 14, star.x));
        star.y = Math.max(24, Math.min(height - 14, star.y));
      }
      for (const { source, target, couple, year: since } of galaxy.links) {
        if (!born(source) || !born(target)) continue;
        if (since !== null && Math.floor(since) > shownYear) continue;
        const chosen = source.id === selectedId || target.id === selectedId;
        const strength = couple ? 0.7 : 0.5;
        context.globalAlpha = near ? (chosen ? 0.95 : 0.08) : strength;
        context.strokeStyle = couple ? "#fff" : STAR_COLORS[target.branch];
        context.lineWidth = couple ? 2.2 : 1.1;
        context.beginPath();
        context.moveTo(source.x, source.y);
        context.lineTo(target.x, target.y);
        context.stroke();
      }
      for (const star of galaxy.stars) {
        if (!born(star)) continue;
        const { person } = star;
        const lit = !near || near.has(star.id);
        const gone =
          person.end !== null &&
          person.endKind !== "living" &&
          Math.floor(person.end) < shownYear;
        const alpha = lit ? (gone ? 0.62 : 1) : 0.18;
        const radius = Math.max(2.5, star.radius * scale);
        context.fillStyle = STAR_COLORS[star.branch];
        context.globalAlpha = alpha * 0.18;
        context.beginPath();
        context.arc(star.x, star.y, radius * 2.3 + 2, 0, 7);
        context.fill();
        context.globalAlpha = alpha;
        context.beginPath();
        context.arc(star.x, star.y, radius, 0, 7);
        context.fill();
        if (star.id === selectedId) {
          context.strokeStyle = "#fff";
          context.lineWidth = 3;
          context.stroke();
        }
      }
      // Names go on top of everything: the people around the picked person,
      // or the focus person and the head of each side.
      const heads = new Set([
        focusId,
        ...(compact ? [] : Object.values(branches.heads)),
      ]);
      context.globalAlpha = 1;
      context.font = "650 13px 'Manrope Variable', system-ui, sans-serif";
      context.textAlign = "center";
      context.lineJoin = "round";
      context.lineWidth = 4;
      context.strokeStyle = SKY;
      context.fillStyle = "#f0ebe2";
      for (const star of galaxy.stars) {
        if (!born(star) || !(near ?? heads).has(star.id)) continue;
        const half = context.measureText(star.person.name).width / 2 + 6;
        const x = Math.max(half, Math.min(width - half, star.x));
        const y = star.y - star.radius * scale - 7;
        context.strokeText(star.person.name, x, y);
        context.fillText(star.person.name, x, y);
      }
    };
    draw.current();
    // `born` only depends on `shownYear`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [galaxy, graph, branches, focusId, selectedId, shownYear, width, height]);

  const starAt = (event: ReactPointerEvent): GalaxyStar | null => {
    const box = canvas.current!.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    let best: GalaxyStar | null = null;
    let nearest = 16;
    for (const star of galaxy.stars) {
      const distance = Math.hypot(star.x - x, star.y - y);
      if (distance < nearest && born(star)) {
        best = star;
        nearest = distance;
      }
    }
    return best;
  };
  const held = useRef<{
    star: GalaxyStar;
    x: number;
    y: number;
    dragging: boolean;
  } | null>(null);

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const hold = held.current;
    if (!hold) {
      const star = starAt(event);
      event.currentTarget.style.cursor = star ? "pointer" : "";
      if (star) tooltip.show(event, <PersonTooltip person={star.person} />);
      else tooltip.hide();
      return;
    }
    const moved = Math.hypot(event.clientX - hold.x, event.clientY - hold.y);
    if (!hold.dragging && moved < DRAG_THRESHOLD) return;
    if (!hold.dragging) {
      hold.dragging = true;
      tooltip.hide();
      event.currentTarget.setPointerCapture(event.pointerId);
      engine.current?.simulation.alpha(0.35).alphaTarget(0.2).restart();
    }
    const box = event.currentTarget.getBoundingClientRect();
    hold.star.fx = event.clientX - box.left;
    hold.star.fy = event.clientY - box.top;
  };
  const letGo = () => {
    const hold = held.current;
    held.current = null;
    if (!hold?.dragging) return hold?.star ?? null;
    hold.star.fx = null;
    hold.star.fy = null;
    engine.current?.simulation.alphaTarget(0);
    return null;
  };

  const shown = galaxy.stars.filter(born);
  const alive = shown.filter(
    ({ person }) => person.end !== null && Math.floor(person.end) >= shownYear,
  ).length;
  const summary = t("galaxy.summary", {
    count: shown.length,
    year: shownYear,
    alive,
  });
  const ratio =
    typeof window === "undefined" ? 1 : Math.min(3, window.devicePixelRatio);

  return (
    <ChartFrame
      title={t("galaxy.title")}
      description={t("galaxy.description")}
      legend={<BranchLegend graph={graph} branches={branches} />}
      summary={summary}
      note={t("galaxy.note")}
    >
      <div ref={ref} className="space-y-3">
        <canvas
          ref={canvas}
          width={Math.round(width * ratio)}
          height={Math.round(height * ratio)}
          style={{ width: "100%", height }}
          role="img"
          aria-label={`${t("galaxy.title")}. ${summary}`}
          className="block touch-pan-y rounded-xl"
          onPointerDown={(event) => {
            const star = starAt(event);
            if (star) {
              held.current = {
                star,
                x: event.clientX,
                y: event.clientY,
                dragging: false,
              };
            }
          }}
          onPointerMove={onPointerMove}
          onPointerUp={() => {
            const star = letGo();
            if (star) {
              tooltip.hide();
              onSelect(star.id);
            }
          }}
          onPointerCancel={letGo}
          onPointerLeave={() => {
            if (!held.current?.dragging) {
              held.current = null;
              tooltip.hide();
            }
          }}
        />
        <YearPlayer
          value={Math.min(now, Math.max(from, year))}
          min={from}
          max={now}
          playing={playback.playing}
          onToggle={playback.toggle}
          onChange={(value) => {
            playback.stop();
            setYear(value);
          }}
          caption={`${shownYear}`}
        />
      </div>
    </ChartFrame>
  );
}
