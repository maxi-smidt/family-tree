import L from "leaflet";
import { useMemo } from "react";
import { Marker, Polyline, Popup, Tooltip } from "react-leaflet";
import type { Translate } from "@/i18n/types";
import {
  arcHeading,
  arcPoints,
  type FamilyMove,
  type FamilyMoves,
} from "@/lib/family-graph/familyMoves";
import { cn } from "@/lib/utils";
import { MemberNameLink } from "./MemberNameLink";

/** Births this many years back still count as the generation shown. */
export const RECENT_YEARS = 30;

const isRecent = (move: FamilyMove, since: number | null) =>
  since !== null && move.latestYear !== null && move.latestYear >= since;

/**
 * The first birth year that is highlighted: the generation up to `until`, or
 * up to the last move before that, so there is always something to see.
 */
export function highlightedSince(
  { moves }: FamilyMoves,
  until: number | null,
): number | null {
  const latest = moves.reduce<number | null>(
    (year, move) =>
      move.latestYear === null ? year : Math.max(year ?? 0, move.latestYear),
    null,
  );
  if (latest === null) return null;
  return Math.min(until ?? latest, latest) - RECENT_YEARS;
}

function createArrowIcon(heading: number, recent: boolean) {
  return L.divIcon({
    html:
      `<svg viewBox="-2 -2 16 16" width="13" height="13" aria-hidden="true" ` +
      `style="transform:rotate(${heading}deg)"><path d="M1 0 12 6 1 12 3 6Z" stroke-width="1.5" stroke-linejoin="round" paint-order="stroke" ` +
      `class="ft-map-arrow ${recent ? "ft-recent" : "ft-earlier"}"/></svg>`,
    className: "",
    iconSize: [13, 13],
    iconAnchor: [6.5, 6.5],
  });
}

function MoveArc({
  move,
  recent,
  t,
  onShowMember,
}: {
  move: FamilyMove;
  recent: boolean;
  t: Translate;
  onShowMember: (memberId: string) => void;
}) {
  const points = useMemo(() => arcPoints(move.from, move.to), [move]);
  const arrow = useMemo(
    () => createArrowIcon(arcHeading(move.from, move.to), recent),
    [move, recent],
  );
  const weight = Math.min(7, 1.35 + move.children.length * 0.65);
  const title = t("moves-from-to", { from: move.from.name, to: move.to.name });
  return (
    <>
      {/* Leaflet applies className only at creation, before React Leaflet
          applies pathOptions. Draw a casing to separate routes from roads. */}
      <Polyline
        positions={points}
        smoothFactor={0}
        interactive={false}
        className="stroke-card"
        pathOptions={{
          weight: weight + 2,
          opacity: 0.52,
        }}
      />
      <Polyline
        positions={points}
        smoothFactor={0}
        interactive={false}
        className={recent ? "ft-recent" : "ft-earlier"}
        pathOptions={{ weight, opacity: recent ? 1 : 0.83 }}
      />
      <Marker
        position={points[Math.floor(points.length / 2)]}
        icon={arrow}
        zIndexOffset={-1000}
        interactive={false}
        keyboard={false}
      />
      {/* The arc again, invisible and wide enough to point at. */}
      <Polyline
        positions={points}
        smoothFactor={0}
        className="stroke-foreground outline-none hover:[stroke-opacity:0.15]"
        pathOptions={{ weight: 16, opacity: 0 }}
      >
        <Tooltip sticky>
          {title} · {t("moves-people", { count: move.children.length })}
        </Tooltip>
        <Popup maxWidth={300} maxHeight={280}>
          <div className="space-y-2 text-sm">
            <p className="border-b pb-1 font-medium">{title}</p>
            <ul className="space-y-1">
              {move.children.map((child) => (
                <li key={child.id} className="flex justify-between gap-4">
                  <MemberNameLink
                    id={child.id}
                    name={child.name}
                    title={t("show-in-tree")}
                    onShowMember={onShowMember}
                  />
                  <span className="text-muted-foreground tabular-nums">
                    {child.year}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Popup>
      </Polyline>
    </>
  );
}

/** Arcs from parents' birthplaces to where their children were born. */
export function FamilyMovesLayer({
  moves,
  since,
  t,
  onShowMember,
}: {
  moves: FamilyMoves;
  since: number | null;
  t: Translate;
  onShowMember: (memberId: string) => void;
}) {
  return moves.moves.map((move) => {
    const recent = isRecent(move, since);
    return (
      // Leaflet only reads a path's class when it creates it.
      <MoveArc
        key={`${move.id}:${recent}`}
        move={move}
        recent={recent}
        t={t}
        onShowMember={onShowMember}
      />
    );
  });
}

/** What the arcs mean, and how much the family moved in numbers. */
export function FamilyMovesLegend({
  moves,
  since,
  t,
}: {
  moves: FamilyMoves;
  since: number | null;
  t: Translate;
}) {
  const latest = since === null ? null : since + RECENT_YEARS;
  const hasEarlier = moves.moves.some((move) => !isRecent(move, since));
  return (
    <div
      role="note"
      aria-label={t("moves")}
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t bg-card px-4 py-2.5 text-xs"
    >
      {moves.moves.length > 0 && (
        <ul className="flex flex-wrap gap-x-3 gap-y-0.5 font-medium">
          {since !== null && (
            <LegendLine className="ft-recent">
              {t("moves-born", { from: since, to: latest })}
            </LegendLine>
          )}
          {hasEarlier && (
            <LegendLine className="ft-earlier">{t("moves-earlier")}</LegendLine>
          )}
        </ul>
      )}
      <p className="text-muted-foreground">
        {moves.comparable === 0
          ? t("moves-none")
          : t("moves-summary", {
              count: moves.comparable,
              moved: moves.moved,
            })}
      </p>
    </div>
  );
}

function LegendLine({
  className,
  children,
}: {
  className: string;
  children: string;
}) {
  return (
    <li className="flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={cn("w-6 border-t-[3px]", className)}
      />
      {children}
    </li>
  );
}
