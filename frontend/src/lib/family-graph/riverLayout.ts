import {
  ancestorsOf,
  isDated,
  partnersOf,
  type DatedPerson,
  type FamilyGraph,
} from "./familyGraph";
import type { LinearScale } from "./scales";

export type RiverRow =
  { kind: "person"; id: string } | { kind: "family"; id: string };

/**
 * The people a river follows by default: the focus person's ancestors,
 * siblings, partners and descendants.
 */
export function directLine(graph: FamilyGraph, focusId: string): Set<string> {
  const line = new Set([focusId, ...ancestorsOf(graph, focusId).keys()]);
  const origin = graph.people.get(focusId)?.origin;
  if (origin) {
    graph.families.get(origin)!.children.forEach((id) => line.add(id));
  }
  partnersOf(graph, focusId).forEach((id) => line.add(id));
  const descend = (id: string) => {
    for (const child of graph.people.get(id)?.children ?? []) {
      if (line.has(child)) continue;
      line.add(child);
      descend(child);
    }
  };
  descend(focusId);
  return line;
}

/**
 * Stacks people and couples into rows so that families stay together: a
 * couple's row sits between his family above and hers below, with their
 * children in between.
 */
function allRows(graph: FamilyGraph, focusId: string): RiverRow[] {
  const placedPeople = new Set<string>();
  const placedFamilies = new Set<string>();

  // A person, then each family they started with its children and partner.
  const down = (id: string): RiverRow[] => {
    if (placedPeople.has(id)) return [];
    placedPeople.add(id);
    const rows: RiverRow[] = [{ kind: "person", id }];
    for (const familyId of graph.people.get(id)!.families) {
      if (placedFamilies.has(familyId)) continue;
      placedFamilies.add(familyId);
      const family = graph.families.get(familyId)!;
      rows.push({ kind: "family", id: familyId });
      for (const child of family.children) rows.push(...down(child));
      const partner = family.partners.find((p) => p !== id);
      if (partner) rows.push(...sideOf(partner).reverse());
    }
    return rows;
  };

  // The family someone was born into, ending with that person's own row.
  const originOf = (familyId: string, main: string | null): RiverRow[] => {
    placedFamilies.add(familyId);
    const family = graph.families.get(familyId)!;
    const [first, second] = family.partners;
    const above = sideOf(first);
    const siblings = family.children
      .filter((child) => child !== main)
      .flatMap(down);
    const own = main ? down(main) : [];
    const below = second ? sideOf(second).reverse() : [];
    return [
      ...above,
      { kind: "family", id: familyId },
      ...siblings,
      ...own,
      ...below,
    ];
  };

  const sideOf = (id: string): RiverRow[] => {
    if (placedPeople.has(id)) return [];
    const { origin } = graph.people.get(id)!;
    return origin && !placedFamilies.has(origin)
      ? originOf(origin, id)
      : down(id);
  };

  const rowsFrom = (id: string): RiverRow[] => {
    const { origin } = graph.people.get(id)!;
    return origin && !placedFamilies.has(origin)
      ? originOf(origin, null)
      : down(id);
  };

  const rows = rowsFrom(focusId);
  // People who aren't connected to the focus person follow below.
  const rest = [...graph.people.values()]
    .filter((person) => !placedPeople.has(person.id))
    .sort((a, b) => (a.birth ?? Infinity) - (b.birth ?? Infinity));
  for (const person of rest) {
    if (!placedPeople.has(person.id)) rows.push(...rowsFrom(person.id));
  }
  return rows;
}

export interface RiverLayout {
  rows: RiverRow[];
  people: DatedPerson[];
  /** People left out because their birth year isn't known. */
  undated: number;
  from: number;
  to: number;
}

export function riverLayout(
  graph: FamilyGraph,
  focusId: string,
  scope: "direct" | "everyone",
): RiverLayout {
  const included = scope === "direct" ? directLine(graph, focusId) : null;
  const inScope = (id: string) => !included || included.has(id);
  const drawn = (id: string) =>
    inScope(id) && isDated(graph.people.get(id)!) ? 1 : 0;

  const rows = allRows(graph, focusId).filter((row) => {
    if (row.kind === "person") return drawn(row.id) === 1;
    const { start, partners, children } = graph.families.get(row.id)!;
    if (start === null) return false;
    // A couple's row needs something to join: both partners, or a parent
    // and a child.
    const partnersDrawn = partners.reduce((sum, id) => sum + drawn(id), 0);
    return partnersDrawn === 2 || (partnersDrawn === 1 && children.some(drawn));
  });
  const people = rows
    .filter((row) => row.kind === "person")
    .map((row) => graph.people.get(row.id)!)
    .filter(isDated);
  const scopeSize = included?.size ?? graph.people.size;
  const from = Math.min(...people.map((person) => person.birth), graph.now);
  return {
    rows,
    people,
    undated: scopeSize - people.length,
    from: Math.floor(from),
    to: graph.now,
  };
}

/** How many years a line takes to leave its parents or to reach a partner. */
const BEND_YEARS = 7;

/** The SVG path of one life, and where it ends. */
export function riverPath(
  graph: FamilyGraph,
  person: DatedPerson,
  x: LinearScale,
  rowY: (row: RiverRow) => number | undefined,
): { d: string; endX: number; endY: number } {
  const own = rowY({ kind: "person", id: person.id }) ?? 0;
  const birthY =
    person.origin === null
      ? undefined
      : rowY({ kind: "family", id: person.origin });
  let year = person.birth;
  let y = birthY ?? own;
  let d = `M${x(year)},${y}`;
  const bendTo = (toYear: number, toY: number) => {
    const middle = (x(year) + x(toYear)) / 2;
    d += ` C${middle},${y} ${middle},${toY} ${x(toYear)},${toY}`;
    year = toYear;
    y = toY;
  };
  if (birthY !== undefined) {
    bendTo(Math.min(person.birth + BEND_YEARS, person.end), own);
  }
  for (const familyId of person.families) {
    const family = graph.families.get(familyId)!;
    const coupleY = rowY({ kind: "family", id: familyId });
    if (coupleY === undefined || family.start === null) continue;
    if (family.start <= year || family.start > person.end) continue;
    const leave = Math.max(year, family.start - BEND_YEARS);
    d += ` H${x(leave)}`;
    year = leave;
    // Partners run side by side on the couple's row.
    bendTo(family.start, coupleY + (family.partners[0] === person.id ? -2 : 2));
  }
  d += ` H${x(person.end)}`;
  return { d, endX: x(person.end), endY: y };
}
