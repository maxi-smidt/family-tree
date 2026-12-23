import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { useTheme } from "next-themes";
import { useTranslation } from "react-i18next";
import {
  lifeStory,
  type LifeLine,
  type LifeRole,
  type LifeScope,
} from "@/lib/family-graph/lifeStory";
import { classifyRelationship } from "@/utils/graphUtils";
import { formatKinship } from "@/utils/kinship";
import { ChartFrame, ChartOptions, LegendItem } from "./ChartFrame";
import { useChartTooltip } from "./ChartTooltip";
import { drawLife, type LifeColors, type LifeHitTest } from "./lifeRenderer";
import type { ChartProps } from "./types";
import { useChartSize } from "./useChartSize";
import { usePlayback } from "./usePlayback";
import { PersonTooltip } from "./usePersonMark";
import { YearPlayer } from "./YearPlayer";

const YEARS_PER_SECOND = 3;
const RECENT_EVENTS = 3;

const ROLE_COLORS: Record<LifeRole, string> = {
  focus: "--foreground",
  partner: "--viz-d",
  elder: "--viz-a",
  sideline: "--viz-c",
  descendant: "--viz-b",
  "in-law": "--viz-neutral",
};

/** A canvas can't read CSS variables, so look up what they stand for now. */
function readColors(element: Element): LifeColors {
  const style = getComputedStyle(element);
  const read = (name: string) => style.getPropertyValue(name).trim() || "#888";
  return {
    roles: Object.fromEntries(
      Object.entries(ROLE_COLORS).map(([role, name]) => [role, read(name)]),
    ) as Record<LifeRole, string>,
    text: read("--foreground"),
    muted: read("--muted-foreground"),
    grid: read("--border"),
    card: read("--card"),
    shade: read("--muted"),
  };
}

export function OneLife({ graph, focusId, selectedId, onSelect }: ChartProps) {
  const { t, i18n } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const tooltip = useChartTooltip();
  const { resolvedTheme } = useTheme();
  const { ref, width, height } = useChartSize();
  const canvas = useRef<HTMLCanvasElement>(null);
  const hitTest = useRef<LifeHitTest>(() => null);
  const [scope, setScope] = useState<LifeScope>("close");
  const [framing, setFraming] = useState<"follow" | "whole">("whole");
  const [picked, setPicked] = useState<{ focusId: string; year: number }>();

  const focus = graph.people.get(focusId)!;
  const story = useMemo(
    () => lifeStory(graph, focusId, scope),
    [graph, focusId, scope],
  );
  const start = story ? story.start : 0;
  const end = story ? story.end : 1;
  // Each new focus person is first shown at the end of their life so far.
  const year =
    picked?.focusId === focusId
      ? Math.max(start, Math.min(end, picked.year))
      : end;
  const setYear = useCallback(
    (next: number) => setPicked({ focusId, year: next }),
    [focusId],
  );
  const playback = usePlayback({
    value: year,
    onChange: setYear,
    min: start,
    max: end,
    yearsPerSecond: YEARS_PER_SECOND,
  });
  const { stop } = playback;
  useEffect(stop, [focusId, stop]);

  const kin = useMemo(() => {
    const terms = new Map<LifeLine, string>();
    if (!story) return terms;
    const members = [...graph.people.values()].map(({ member }) => member);
    for (const line of story.lines) {
      const { id, gender, name } = line.person;
      if (id === focusId) continue;
      const relation = classifyRelationship(members, id, focusId);
      const unnamed = relation.kind === "relative" || relation.kind === "none";
      const via = line.via && graph.people.get(line.via)?.firstName;
      const term = unnamed ? null : formatKinship(relation, gender, i18n.t);
      terms.set(
        line,
        term ?? (via ? t("life.partner-of", { name: via }) : name),
      );
    }
    return terms;
  }, [story, graph, focusId, i18n.t, t]);

  const ratio =
    typeof window === "undefined" ? 1 : Math.min(3, window.devicePixelRatio);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context || !story) return;
    const draw = () => {
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      hitTest.current = drawLife(context, story, {
        width,
        height,
        year,
        whole: framing === "whole",
        colors: readColors(element),
        selectedId,
        kinOf: (line) => kin.get(line) ?? "",
        coupleKinOf: (line) => {
          const parents = focus.parents.includes(line.person.id);
          if (parents) return t("life.parents");
          const grandparents = focus.parents.some(
            (id) =>
              id && graph.people.get(id)?.parents.includes(line.person.id),
          );
          return grandparents
            ? t("life.grandparents")
            : t("life.great-grandparents");
        },
        warLabel: (id) => (id === "ww1" ? t("war-ww1") : t("war-ww2")),
      });
    };
    draw();
    // Text drawn before the web font arrived would keep the fallback font.
    let current = true;
    if (document.fonts?.status === "loading") {
      void document.fonts.ready.then(() => current && draw());
    }
    return () => {
      current = false;
    };
  }, [
    story,
    graph,
    focus,
    kin,
    width,
    height,
    ratio,
    year,
    framing,
    selectedId,
    resolvedTheme,
    t,
  ]);

  const recent = useMemo(() => {
    if (!story) return [];
    const events = story.lines.flatMap((line) => {
      const { person } = line;
      if (person.id === focusId) return [];
      const name = person.firstName;
      const own: { at: number; text: string }[] = [];
      if (line.born) {
        own.push({ at: line.start, text: t("life.was-born", { name }) });
      } else if (line.via && line.start > story.start) {
        const partner = graph.people.get(line.via)!.firstName;
        own.push({
          at: line.start,
          text: t("life.came-together", { name: partner, partner: name }),
        });
      }
      if (line.ending === "died") {
        own.push({ at: line.end, text: t("life.died", { name }) });
      }
      return own;
    });
    return events
      .filter((event) => event.at <= year)
      .sort((a, b) => b.at - a.at)
      .slice(0, RECENT_EVENTS);
  }, [story, graph, focusId, year, t]);

  const lineAt = (event: MouseEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return hitTest.current(event.clientX - box.left, event.clientY - box.top);
  };

  const present = story
    ? story.lines.filter(
        (line) =>
          line.person.id !== focusId && line.start <= year && line.end >= year,
      ).length
    : 0;
  const age = Math.floor(year - start);
  const roles = new Set(story?.lines.map((line) => line.role));
  const legend: { role: LifeRole; label: string }[] = [
    { role: "focus", label: focus.firstName },
    { role: "partner", label: t("life.role-partner") },
    { role: "elder", label: t("life.role-elder") },
    { role: "sideline", label: t("life.role-sideline") },
    { role: "descendant", label: t("life.role-descendant") },
    { role: "in-law", label: t("life.role-in-law") },
  ];

  return (
    <ChartFrame
      title={t("life.title", { name: focus.firstName })}
      description={t("life.description")}
      controls={
        story && (
          <>
            <ChartOptions
              label={t("life.scope")}
              value={scope}
              options={[
                { value: "close", label: t("life.close") },
                { value: "wide", label: t("life.wide") },
              ]}
              onChange={setScope}
            />
            <ChartOptions
              label={t("life.framing")}
              value={framing}
              options={[
                { value: "follow", label: t("life.follow") },
                { value: "whole", label: t("life.whole") },
              ]}
              onChange={setFraming}
            />
            <YearPlayer
              value={year}
              min={start}
              max={end}
              playing={playback.playing}
              onToggle={playback.toggle}
              onChange={(next) => {
                playback.stop();
                setYear(next);
              }}
              caption={t("life.age", { count: age })}
            />
          </>
        )
      }
      legend={
        story &&
        legend
          .filter(({ role }) => roles.has(role))
          .map(({ role, label }) => (
            <LegendItem
              key={role}
              color={`var(${ROLE_COLORS[role]})`}
              shape="line"
            >
              {label}
            </LegendItem>
          ))
      }
      summary={
        story && (
          <>
            {t("life.summary", {
              count: present,
              name: focus.firstName,
              year: Math.floor(year),
            })}
            {recent.length > 0 && (
              <ol
                className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-medium text-muted-foreground"
                aria-label={t("life.recent")}
              >
                {recent.map(({ at, text }, index) => (
                  <li key={index} className="flex items-baseline gap-2">
                    <span className="font-bold text-primary">
                      {Math.floor(at)}
                    </span>
                    {text}
                  </li>
                ))}
              </ol>
            )}
          </>
        )
      }
    >
      <div ref={ref} className="ft-plot">
        {story ? (
          <canvas
            ref={canvas}
            width={Math.round(width * ratio)}
            height={Math.round(height * ratio)}
            style={{ width: "100%", height }}
            role="img"
            aria-label={t("life.title", { name: focus.firstName })}
            className="block"
            onPointerMove={(event) => {
              const line = lineAt(event);
              event.currentTarget.style.cursor = line ? "pointer" : "";
              if (!line) return tooltip.hide();
              tooltip.show(
                event,
                <PersonTooltip person={line.person} note={kin.get(line)} />,
              );
            }}
            onPointerLeave={tooltip.hide}
            onClick={(event) => {
              const line = lineAt(event);
              if (!line) return;
              tooltip.hide();
              onSelect(line.person.id);
            }}
          />
        ) : (
          <p className="grid h-full place-items-center text-center text-sm text-muted-foreground">
            {t("life.no-birth-year", { name: focus.name })}
          </p>
        )}
      </div>
    </ChartFrame>
  );
}
