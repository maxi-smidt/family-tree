import type { Member } from "@/types/member";

export interface Coordinate {
  lat: number;
  lon: number;
}

export interface PlacedBirthplace extends Coordinate {
  name: string;
}

export interface MovedChild {
  id: string;
  name: string;
  /** Birth year, `null` when it isn't known. */
  year: number | null;
}

/** People born away from where a parent was born, between two places. */
export interface FamilyMove {
  id: string;
  from: PlacedBirthplace;
  to: PlacedBirthplace;
  /** In birth order, undated ones first. */
  children: MovedChild[];
  /** Latest birth on this move; `null` when none is dated. */
  latestYear: number | null;
}

export interface FamilyMoves {
  /** Oldest first, so recent moves are drawn on top. */
  moves: FamilyMove[];
  /** Children whose own and at least one parent's birthplace is on the map. */
  comparable: number;
  /** How many of those were born away from a parent's birthplace. */
  moved: number;
}

const yearOf = (member: Member): number | null => {
  const match = /^(\d{4})/.exec(member.date.birth ?? "");
  return match ? Number(match[1]) : null;
};

/** Two spellings of one place resolve to (nearly) the same point. */
const placeKey = ({ lat, lon }: Coordinate) =>
  `${lat.toFixed(2)},${lon.toFixed(2)}`;

/**
 * Compares each child's birthplace with their parents'. `include` narrows it
 * to some children, e.g. those born by the year the map shows.
 */
export function familyMoves(
  members: Member[],
  locate: (location: string) => Coordinate | null,
  include: (child: Member, year: number | null) => boolean = () => true,
): FamilyMoves {
  const byId = new Map(members.map((member) => [member.id, member]));
  const birthplaceOf = (id: string | null): PlacedBirthplace | null => {
    const name = id ? byId.get(id)?.birthplace : null;
    const point = name ? locate(name) : null;
    return name && point ? { name, lat: point.lat, lon: point.lon } : null;
  };

  const moves = new Map<string, FamilyMove>();
  let comparable = 0;
  let moved = 0;
  for (const child of members) {
    const year = yearOf(child);
    if (!include(child, year)) continue;
    const to = birthplaceOf(child.id);
    if (!to) continue;
    const origins = new Map<string, PlacedBirthplace>();
    for (const parent of [
      child.parents.paternalParent,
      child.parents.maternalParent,
    ]) {
      const from = birthplaceOf(parent);
      if (from) origins.set(placeKey(from), from);
    }
    if (origins.size === 0) continue;
    comparable++;
    origins.delete(placeKey(to));
    if (origins.size > 0) moved++;
    for (const [fromKey, from] of origins) {
      const id = `${fromKey}>${placeKey(to)}`;
      let move = moves.get(id);
      if (!move) {
        move = { id, from, to, children: [], latestYear: null };
        moves.set(id, move);
      }
      move.children.push({
        id: child.id,
        name: [child.firstName, child.lastName].filter(Boolean).join(" "),
        year,
      });
      if (year !== null) {
        move.latestYear = Math.max(move.latestYear ?? year, year);
      }
    }
  }

  const byBirth = (a: number | null, b: number | null) =>
    (a ?? -Infinity) === (b ?? -Infinity)
      ? 0
      : (a ?? -Infinity) - (b ?? -Infinity);
  for (const move of moves.values()) {
    move.children.sort((a, b) => byBirth(a.year, b.year));
  }
  return {
    moves: [...moves.values()].sort((a, b) =>
      byBirth(a.latestYear, b.latestYear),
    ),
    comparable,
    moved,
  };
}

/** The direct ancestors and descendants of `memberId`, themselves included. */
export function lineageOf(members: Member[], memberId: string): Set<string> {
  const byId = new Map(members.map((member) => [member.id, member]));
  const children = new Map<string, string[]>();
  for (const { id, parents } of members) {
    for (const parent of [parents.paternalParent, parents.maternalParent]) {
      if (parent) children.set(parent, [...(children.get(parent) ?? []), id]);
    }
  }
  const lineage = new Set([memberId]);
  const walk = (next: (id: string) => (string | null)[]) => {
    const queue = [memberId];
    for (let i = 0; i < queue.length; i++) {
      for (const id of next(queue[i])) {
        if (!id || lineage.has(id)) continue;
        lineage.add(id);
        queue.push(id);
      }
    }
  };
  walk((id) => {
    const parents = byId.get(id)?.parents;
    return parents ? [parents.paternalParent, parents.maternalParent] : [];
  });
  walk((id) => children.get(id) ?? []);
  return lineage;
}

const MERCATOR_LIMIT = 85;
const RADIANS = Math.PI / 180;

const project = ({ lat, lon }: Coordinate): [number, number] => {
  const bounded = Math.max(-MERCATOR_LIMIT, Math.min(MERCATOR_LIMIT, lat));
  return [
    lon,
    Math.log(Math.tan(Math.PI / 4 + (bounded * RADIANS) / 2)) / RADIANS,
  ];
};
const unproject = ([x, y]: [number, number]): [number, number] => [
  (2 * Math.atan(Math.exp(y * RADIANS)) - Math.PI / 2) / RADIANS,
  x,
];

/**
 * Points along a curve from `from` to `to`, bowed to the left of the way
 * there, so the way back shows as a second arc. Computed on the projected map,
 * which keeps the bow the same at every zoom level.
 */
export function arcPoints(
  from: Coordinate,
  to: Coordinate,
  steps = 32,
): [number, number][] {
  const [x0, y0] = project(from);
  const [x1, y1] = project(to);
  const bow = 0.2;
  const cx = (x0 + x1) / 2 - (y1 - y0) * bow;
  const cy = (y0 + y1) / 2 + (x1 - x0) * bow;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const u = 1 - t;
    return unproject([
      u * u * x0 + 2 * u * t * cx + t * t * x1,
      u * u * y0 + 2 * u * t * cy + t * t * y1,
    ]);
  });
}

/** Which way an arc points halfway along, in degrees clockwise from east. */
export function arcHeading(from: Coordinate, to: Coordinate): number {
  // Halfway, the curve runs parallel to the straight line between its ends.
  const [x0, y0] = project(from);
  const [x1, y1] = project(to);
  return -Math.atan2(y1 - y0, x1 - x0) / RADIANS;
}
