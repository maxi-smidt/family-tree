import { ancestorsOf, type FamilyGraph } from "./familyGraph";

/** Half the opening of the fan, in radians from straight up. */
export const FAN_HALF_ANGLE = 1.92;

export interface FanCell {
  /** 0 is the person in the middle, 1 their parents, 2 grandparents, … */
  ring: number;
  /** Position within the ring; the father's side comes first. */
  index: number;
  /** `null` for a parent who isn't recorded. */
  personId: string | null;
  /** The person this cell is the parent of; `null` in the middle. */
  childId: string | null;
  startAngle: number;
  endAngle: number;
}

export interface FanLayout {
  rings: number;
  cells: FanCell[];
  /** Ancestors known within the rings shown, and how many there could be. */
  known: number;
  possible: number;
}

/**
 * The ancestors of `focusId` as ring segments. Shows one ring past the oldest
 * known generation, so the gaps to research are visible, within `maxRings`.
 */
export function fanLayout(
  graph: FamilyGraph,
  focusId: string,
  maxRings: number,
): FanLayout {
  const knownDepth = Math.max(0, ...ancestorsOf(graph, focusId).values());
  const rings = Math.max(2, Math.min(maxRings, knownDepth + 1));
  const cells: FanCell[] = [];
  const add = (
    personId: string | null,
    childId: string | null,
    ring: number,
    index: number,
  ) => {
    const share = (2 * FAN_HALF_ANGLE) / 2 ** ring;
    cells.push({
      ring,
      index,
      personId,
      childId,
      startAngle: -FAN_HALF_ANGLE + share * index,
      endAngle: -FAN_HALF_ANGLE + share * (index + 1),
    });
    if (!personId || ring === rings) return;
    const [father, mother] = graph.people.get(personId)?.parents ?? [];
    add(father ?? null, personId, ring + 1, index * 2);
    add(mother ?? null, personId, ring + 1, index * 2 + 1);
  };
  add(focusId, null, 0, 0);
  return {
    rings,
    cells,
    known: cells.filter((cell) => cell.ring > 0 && cell.personId).length,
    possible: 2 ** (rings + 1) - 2,
  };
}
