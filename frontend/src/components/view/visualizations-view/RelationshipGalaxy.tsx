import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { Simulation } from "d3-force";
import { useTranslation } from "react-i18next";
import {
  closestRelatives,
  isAliveIn,
  isDated,
} from "@/lib/family-graph/familyGraph";
import { galaxyLabels } from "./galaxyLabels";
import { BranchLegend } from "./BranchLegend";
import { ChartFrame } from "./ChartFrame";
import { useChartTooltip } from "./ChartTooltip";
import { buildGalaxy, settleGalaxy, type GalaxyStar } from "./galaxyLayout";
import type { ChartProps } from "./types";
import { useChartSize } from "./useChartSize";
import { usePlayback } from "./usePlayback";
import { PersonTooltip } from "./usePersonMark";
import { YearPlayer } from "./YearPlayer";

// Use brighter shades of the branch colours on the permanent night sky.
const SKY = "#0b1322";
const STAR_COLORS = {
  a: "#73b9ff",
  b: "#ffbd6a",
  c: "#58e2bd",
  d: "#ff83a5",
  joined: "#ece3cc",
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
  const { ref, width, height } = useChartSize();
  const canvas = useRef<HTMLCanvasElement>(null);

  const galaxy = useMemo(() => buildGalaxy(graph, branches), [graph, branches]);
  const now = Math.floor(graph.now);
  const from = useMemo(() => {
    const births = galaxy.stars.flatMap(({ person }) => person.birth ?? []);
    return Math.min(now - 1, ...births.map(Math.floor));
  }, [galaxy, now]);
  const [pointedId, setPointedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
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

  const shown = useMemo(
    () =>
      galaxy.stars.filter(
        ({ person }) =>
          person.birth === null || Math.floor(person.birth) <= shownYear,
      ),
    [galaxy, shownYear],
  );
  // Passing through a star or grazing its edge shouldn't flash a tooltip.
  // Keep the last preview while the pointer crosses a small gap.
  useEffect(() => {
    if (pointedId === hoverId) return;
    const timer = window.setTimeout(
      () => setHoverId(pointedId),
      pointedId ? 70 : 110,
    );
    return () => window.clearTimeout(timer);
  }, [pointedId, hoverId]);

  useEffect(() => {
    const star = shown.find(({ id }) => id === hoverId);
    if (!star || !canvas.current) return;
    const box = canvas.current.getBoundingClientRect();
    tooltip.show(
      { clientX: box.left + star.x, clientY: box.top + star.y - 6 },
      <PersonTooltip person={star.person} />,
    );
    return () => tooltip.hide();
  }, [hoverId, shown, tooltip, width, height]);

  function clearPreview() {
    setPointedId(null);
    setHoverId(null);
  }

  // Reserve changes to the label layout and background contrast for a
  // deliberate selection. Hover only accents the star and its direct links.
  const activeId = shown.some((star) => star.id === selectedId)
    ? selectedId
    : null;
  const near = useMemo(
    () => (activeId ? closestRelatives(graph, activeId) : null),
    [graph, activeId],
  );

  useEffect(() => {
    const priority = new Set([
      activeId,
      focusId,
      ...Object.values(branches.heads),
    ]);
    const candidates = shown
      .filter((star) =>
        near ? near.has(star.id) : priority.has(star.id) || shown.length <= 18,
      )
      .sort((a, b) => {
        const rank = (id: string) =>
          id === activeId ? 0 : id === focusId ? 1 : priority.has(id) ? 2 : 3;
        return rank(a.id) - rank(b.id);
      });
    const visible = new Set(shown);
    const litLinks = galaxy.links.filter(
      ({ source, target, year }) =>
        visible.has(source) &&
        visible.has(target) &&
        (year === null || Math.floor(year) <= shownYear),
    );
    let sky: CanvasGradient | undefined;
    draw.current = () => {
      const context = canvas.current?.getContext("2d");
      if (!context || !engine.current) return;
      const { scale } = engine.current;
      const ratio = canvas.current!.width / width;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.globalAlpha = 1;
      if (!sky) {
        sky = context.createRadialGradient(
          width / 2,
          height / 2,
          0,
          width / 2,
          height / 2,
          Math.hypot(width, height) / 2,
        );
        sky.addColorStop(0, "#1c3041");
        sky.addColorStop(1, SKY);
      }
      context.fillStyle = sky;
      context.fillRect(0, 0, width, height);
      context.fillStyle = "#fff";
      for (const dot of BACKDROP) {
        context.globalAlpha = dot.opacity;
        context.beginPath();
        context.arc(dot.x * width, dot.y * height, dot.radius, 0, 7);
        context.fill();
      }
      const radiusOf = (star: GalaxyStar) =>
        Math.max(3, star.radius * scale) + (star.id === focusId ? 2 : 0);
      for (const star of shown) {
        const edge = radiusOf(star) + 10;
        star.x = Math.max(edge, Math.min(width - edge, star.x));
        star.y = Math.max(edge, Math.min(height - edge, star.y));
      }
      for (const { source, target, couple } of litLinks) {
        const chosen = source.id === activeId || target.id === activeId;
        const preview = source.id === hoverId || target.id === hoverId;
        const strength = couple ? 0.8 : 0.6;
        context.globalAlpha = chosen || preview ? 0.95 : near ? 0.08 : strength;
        context.strokeStyle = couple
          ? "#fff"
          : STAR_COLORS[
              target.branch === "joined" ? source.branch : target.branch
            ];
        context.lineWidth = chosen || preview ? 2.6 : couple ? 1.8 : 1.3;
        context.beginPath();
        context.moveTo(source.x, source.y);
        context.lineTo(target.x, target.y);
        context.stroke();
      }
      for (const star of shown) {
        const { person } = star;
        const lit = !near || near.has(star.id) || star.id === hoverId;
        const gone =
          person.end !== null &&
          person.endKind !== "living" &&
          Math.floor(person.end) < shownYear;
        const alpha = lit ? (gone ? 0.78 : 1) : 0.18;
        const radius = radiusOf(star);
        const color = STAR_COLORS[star.branch];
        const halo = radius * 2.6 + 4;
        if (shown.length < 500) {
          const glow = context.createRadialGradient(
            star.x,
            star.y,
            0,
            star.x,
            star.y,
            halo,
          );
          glow.addColorStop(0, color);
          glow.addColorStop(1, color + "00");
          context.globalAlpha = alpha * 0.42;
          context.fillStyle = glow;
          context.fillRect(star.x - halo, star.y - halo, halo * 2, halo * 2);
        }
        context.globalAlpha = alpha;
        context.beginPath();
        context.arc(star.x, star.y, radius, 0, 2 * Math.PI);
        context.fillStyle = color;
        context.fill();
        context.strokeStyle = SKY;
        context.lineWidth = 1.2;
        context.stroke();
        const highlighted = star.id === activeId || star.id === hoverId;
        if (highlighted || star.id === focusId) {
          context.beginPath();
          context.arc(star.x, star.y, radius + 3.5, 0, 2 * Math.PI);
          context.strokeStyle = highlighted ? "#fff" : color;
          context.lineWidth = highlighted ? 2.5 : 1.2;
          context.stroke();
        }
      }
      context.globalAlpha = 1;
      context.font = "650 13px 'Manrope Variable', system-ui, sans-serif";
      context.textAlign = "center";
      context.lineJoin = "round";
      context.lineWidth = 4;
      context.strokeStyle = SKY;
      context.fillStyle = "#fff";
      for (const { x, y, text } of galaxyLabels(
        shown,
        candidates,
        width,
        height,
        radiusOf,
        (text) => context.measureText(text).width,
      )) {
        context.strokeText(text, x, y + 4.5);
        context.fillText(text, x, y + 4.5);
      }
    };
    draw.current();
  }, [
    galaxy,
    shown,
    near,
    branches,
    focusId,
    activeId,
    hoverId,
    shownYear,
    width,
    height,
  ]);

  const starAt = (event: ReactPointerEvent): GalaxyStar | null => {
    const box = canvas.current!.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    let best: GalaxyStar | null = null;
    let nearest = 16;
    for (const star of shown) {
      const distance = Math.hypot(star.x - x, star.y - y);
      if (distance < nearest) {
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
      setPointedId(star?.id ?? null);
      event.currentTarget.style.cursor = star ? "grab" : "";
      return;
    }
    const moved = Math.hypot(event.clientX - hold.x, event.clientY - hold.y);
    if (!hold.dragging && moved < DRAG_THRESHOLD) return;
    if (!hold.dragging) {
      hold.dragging = true;
      event.currentTarget.style.cursor = "grabbing";
      clearPreview();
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

  const alive = shown.filter(
    ({ person }) => isDated(person) && isAliveIn(person, shownYear),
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
      />
      <div ref={ref} className="ft-plot">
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
              clearPreview();
              onSelect(star.id);
            }
          }}
          onPointerCancel={() => {
            letGo();
            clearPreview();
          }}
          onPointerLeave={() => {
            clearPreview();
            if (!held.current?.dragging) held.current = null;
          }}
        />
      </div>
    </ChartFrame>
  );
}
