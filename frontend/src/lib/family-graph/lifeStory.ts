import {
  isDated,
  type DatedPerson,
  type FamilyGraph,
  type GraphFamily,
} from "./familyGraph";

/**
 * One life with the people in it, for the "One life" chart: everyone is a
 * line from when they came into the focus person's life (birth or marriage)
 * to when they left it, and couples share a strand.
 */

export type LifeScope = "close" | "wide";

export type LifeRole =
  "focus" | "partner" | "elder" | "sideline" | "descendant" | "in-law";

export interface LifeLine {
  person: DatedPerson;
  role: LifeRole;
  /** When the line starts and stops, clipped to the focus person's life. */
  start: number;
  end: number;
  /** Came into the story by being born, and so gets joined to a parent. */
  born: boolean;
  /** Why the line stops before the focus person's own does. */
  ending: "died" | "left" | null;
  /** The relative this person joined the story with, for in-laws. */
  via: string | null;
  strand: LifeStrand;
  /** Which way round this line goes in its strand: partners get opposites. */
  side: 1 | -1;
  /** How closely it is wound with a partner (0–1), per step. */
  twist: Float32Array;
  /** Distance from the strand's middle in pixels, per step. */
  offset: Float32Array;
}

/** People who share a place: a single person, or partners. */
export interface LifeStrand {
  lines: LifeLine[];
  /** Where the strand sits among the others; the focus person is at 0. */
  order: number;
  start: number;
  end: number;
  /** Position across the chart (0–1), per step; NaN before and after. */
  position: Float32Array;
}

export interface LifeStory {
  focus: DatedPerson;
  start: number;
  end: number;
  lines: LifeLine[];
  /** Left to right. */
  strands: LifeStrand[];
  /** Times two partners were together, for drawing the twists. */
  bonds: LifeBond[];
}

export interface LifeBond {
  lines: [LifeLine, LifeLine];
  start: number;
  end: number;
}

/** Resolution of the precomputed positions, in years. */
export const LIFE_STEP = 0.1;
const SMOOTHING_STEPS = 9;
const SMOOTHING_PASSES = 3;
/** Gap between people who share a strand without being together, in pixels. */
const APART = 24;

// Relatives as "generations up, then generations down" from the focus person.
const CLOSE_FAMILY = new Set(["1,0", "2,0", "1,1", "0,1", "0,2"]);
const WIDER_FAMILY = new Set([
  ...CLOSE_FAMILY,
  ...["3,0", "2,1", "2,2", "1,2", "0,3"],
]);

interface Relative {
  up: number;
  down: number;
  /** -1 on the father's side, 1 on the mother's, 0 for the own line. */
  side: -1 | 0 | 1;
  /** For ancestors: the family that makes them one. */
  family: string | null;
}

function bloodRelatives(
  graph: FamilyGraph,
  focusId: string,
): Map<string, Relative> {
  const relatives = new Map<string, Relative>([
    [focusId, { up: 0, down: 0, side: 0, family: null }],
  ]);
  const ancestors = [focusId];
  for (let i = 0; i < ancestors.length; i++) {
    const person = graph.people.get(ancestors[i])!;
    const { up, side } = relatives.get(person.id)!;
    if (up === 3) continue;
    person.parents.forEach((parent, slot) => {
      if (!parent || relatives.has(parent)) return;
      relatives.set(parent, {
        up: up + 1,
        down: 0,
        side: side || (slot === 0 ? -1 : 1),
        family: person.origin,
      });
      ancestors.push(parent);
    });
  }
  // Ancestors are in order of distance, so everyone is counted from the
  // nearest one they share with the focus person.
  const descend = (id: string, from: Relative, down: number) => {
    for (const child of graph.people.get(id)!.children) {
      if (relatives.has(child)) continue;
      relatives.set(child, { ...from, down, family: null });
      if (down < 3) descend(child, from, down + 1);
    }
  };
  for (const id of ancestors) descend(id, relatives.get(id)!, 1);
  return relatives;
}

function roleOf({ up, down }: Relative): LifeRole {
  if (up === 0) return down === 0 ? "focus" : "descendant";
  return down === 0 ? "elder" : "sideline";
}

/** When a couple stopped being one: divorce, or either's next partner. */
function coupleEnd(graph: FamilyGraph, family: GraphFamily): number {
  let end = family.divorced ?? Infinity;
  for (const partner of family.partners) {
    for (const id of graph.people.get(partner)!.families) {
      const { start } = graph.families.get(id)!;
      if (id !== family.id && start !== null && start > (family.start ?? 0)) {
        end = Math.min(end, start);
      }
    }
  }
  return end;
}

export function lifeStory(
  graph: FamilyGraph,
  focusId: string,
  scope: LifeScope,
): LifeStory | null {
  const focus = graph.people.get(focusId);
  if (!focus || !isDated(focus)) return null;
  const start = focus.birth;
  // Someone known only from their birth still gets a visible sliver.
  const end = Math.max(focus.end, start + 1);
  const steps = Math.ceil((end - start) / LIFE_STEP) + 1;

  const lines: LifeLine[] = [];
  const bonds: LifeBond[] = [];
  const strands = new Map<string, LifeStrand>();
  const strandAt = (key: string, order: number): LifeStrand => {
    let strand = strands.get(key);
    if (!strand) {
      strand = {
        lines: [],
        order,
        start: Infinity,
        end: -Infinity,
        position: new Float32Array(steps).fill(NaN),
      };
      strands.set(key, strand);
    }
    return strand;
  };
  const addLine = (
    line: Omit<LifeLine, "strand" | "twist" | "offset">,
    strand: LifeStrand,
  ): LifeLine | null => {
    // Too short to be seen, or not in this life at all.
    if (line.end - line.start < 0.15) return null;
    const added: LifeLine = {
      ...line,
      strand,
      twist: new Float32Array(steps),
      offset: new Float32Array(steps),
    };
    strand.lines.push(added);
    strand.start = Math.min(strand.start, added.start);
    strand.end = Math.max(strand.end, added.end);
    lines.push(added);
    return added;
  };

  const inScope = scope === "close" ? CLOSE_FAMILY : WIDER_FAMILY;
  const relatives = bloodRelatives(graph, focusId);
  let index = 0;
  for (const [id, relative] of relatives) {
    const { up, down, side, family } = relative;
    const person = graph.people.get(id)!;
    if (id !== focusId && !inScope.has(`${up},${down}`)) continue;
    index++;

    // Parents flank the focus person, each side of the family keeps to its
    // side, and descendants spread out to both.
    const alternate = index % 2 === 0 ? 1 : -1;
    let order: number;
    if (id === focusId) order = 0;
    else if (up === 1 && down === 0) order = -0.35;
    else if (up === 0) order = alternate * (0.2 + down * 0.1 + index * 0.004);
    else {
      order =
        (up === 1 ? alternate : side) * (up + down * 0.35 + index * 0.012);
    }
    const strand = strandAt(family ?? id, order);
    const own = isDated(person)
      ? addLine(
          {
            person,
            role: roleOf(relative),
            start: Math.max(start, person.birth),
            end: Math.min(end, person.end),
            born: id !== focusId && person.birth >= start,
            ending: endingOf(person, end),
            via: null,
            side: family && person.id === partnerOf(graph, family) ? -1 : 1,
          },
          strand,
        )
      : null;

    for (const familyId of person.families) {
      const couple = graph.families.get(familyId)!;
      const partnerId = couple.partners.find((partner) => partner !== id);
      if (!partnerId || relatives.has(partnerId)) continue;
      const partner = graph.people.get(partnerId)!;
      if (!isDated(partner) || couple.start === null) continue;
      const until = coupleEnd(graph, couple);
      const stops = Math.min(partner.end, until);
      const joined = addLine(
        {
          person: partner,
          role: id === focusId ? "partner" : "in-law",
          start: Math.max(start, couple.start),
          end: Math.min(end, stops),
          born: false,
          ending:
            stops === partner.end
              ? endingOf(partner, end)
              : stops < end
                ? "left"
                : null,
          via: id,
          side: own?.side === -1 ? 1 : -1,
        },
        strand,
      );
      if (own && joined) {
        bonds.push({
          lines: [own, joined],
          start: joined.start,
          end: Math.min(own.end, joined.end),
        });
      }
    }
  }

  // Two ancestors who are a couple are both in the story already.
  for (const strand of strands.values()) {
    const elders = strand.lines.filter((line) => line.role === "elder");
    if (elders.length !== 2) continue;
    const [a, b] = elders as [LifeLine, LifeLine];
    const couple = [...graph.families.values()].find(
      ({ partners }) =>
        partners.includes(a.person.id) && partners.includes(b.person.id),
    );
    const from = Math.max(a.start, b.start);
    const until = Math.min(
      a.end,
      b.end,
      couple ? coupleEnd(graph, couple) : Infinity,
    );
    if (until > from) bonds.push({ lines: [a, b], start: from, end: until });
  }

  const ordered = [...strands.values()]
    .filter((strand) => strand.lines.length > 0)
    .sort((a, b) => a.order - b.order);
  arrangeStrands(ordered, bonds, start, steps);
  return { focus, start, end, lines, strands: ordered, bonds };
}

function endingOf(person: DatedPerson, storyEnd: number) {
  if (person.end >= storyEnd) return null;
  return person.endKind === "died" ? "died" : "left";
}

function partnerOf(graph: FamilyGraph, familyId: string): string | undefined {
  return graph.families.get(familyId)!.partners[1];
}

/** Fills in where every strand and line is at every step. */
function arrangeStrands(
  strands: LifeStrand[],
  bonds: LifeBond[],
  start: number,
  steps: number,
) {
  for (let i = 0; i < steps; i++) {
    const year = start + i * LIFE_STEP;
    const present = strands.filter((s) => s.start <= year && s.end >= year);
    present.forEach((strand, slot) => {
      strand.position[i] = (slot + 0.5) / present.length;
    });
    const together = new Map<LifeLine, LifeLine>();
    for (const { lines, start: from, end: until } of bonds) {
      if (from > year || until < year) continue;
      together.set(lines[0], lines[1]);
      together.set(lines[1], lines[0]);
    }
    for (const strand of present) {
      const alive = strand.lines.filter(
        (line) => line.start <= year && line.end >= year,
      );
      // A couple stands together; anyone else in the strand beside it.
      const spots: LifeLine[][] = [];
      for (const line of alive) {
        const partner = together.get(line);
        const spot = partner && spots.find((s) => s.includes(partner));
        if (spot) spot.push(line);
        else spots.push([line]);
      }
      spots.forEach((spot, slot) => {
        for (const line of spot) {
          line.twist[i] = together.has(line) ? 1 : 0;
          line.offset[i] = (slot - (spots.length - 1) / 2) * APART;
        }
      });
    }
  }
  for (const strand of strands) {
    smooth(strand.position);
    for (const line of strand.lines) {
      const [first, last] = lifeRange(line, start, steps);
      smooth(line.twist, first, last);
      smooth(line.offset, first, last);
    }
  }
}

function lifeRange(
  { start, end }: { start: number; end: number },
  storyStart: number,
  steps: number,
): [number, number] {
  const first = Math.ceil((start - storyStart) / LIFE_STEP - 1e-6);
  const last = Math.floor((end - storyStart) / LIFE_STEP + 1e-6);
  return [
    Math.max(0, Math.min(steps - 1, first)),
    Math.max(0, Math.min(steps - 1, last)),
  ];
}

/** Moving average over `[first, last]`, or over all the numbers in `values`. */
function smooth(values: Float32Array, first?: number, last?: number) {
  let from = first ?? values.findIndex((value) => !Number.isNaN(value));
  if (from < 0) return;
  let to = last ?? values.length - 1;
  if (last === undefined) while (Number.isNaN(values[to])) to--;
  if (from > to) [from, to] = [to, from];
  const width = 2 * SMOOTHING_STEPS + 1;
  for (let pass = 0; pass < SMOOTHING_PASSES; pass++) {
    const source = values.slice();
    for (let i = from; i <= to; i++) {
      let sum = 0;
      for (let j = i - SMOOTHING_STEPS; j <= i + SMOOTHING_STEPS; j++) {
        sum += source[Math.max(from, Math.min(to, j))];
      }
      values[i] = sum / width;
    }
  }
}

/** Reads a per-step array between its steps, held at the line's ends. */
export function sampleStep(
  values: Float32Array,
  year: number,
  storyStart: number,
  span: { start: number; end: number },
): number {
  const [first, last] = lifeRange(span, storyStart, values.length);
  const at = Math.max(first, Math.min(last, (year - storyStart) / LIFE_STEP));
  const below = Math.floor(at);
  const above = Math.min(last, below + 1);
  return values[below] + (values[above] - values[below]) * (at - below);
}
