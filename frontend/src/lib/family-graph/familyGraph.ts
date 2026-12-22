import type { Event } from "@/types/event";
import { isDeceased, type Gender, type Member } from "@/types/member";
import { memberPairKey } from "@/utils/graphUtils";
import { COUPLE_RELATION_TYPES } from "@/utils/relationKinds";

/**
 * The workspace's people as a graph the visualizations can walk: who belongs
 * to which family, and where each life and each marriage sits in time. Pure
 * (no React, no i18n), and built once from the member and event stores.
 */

/** How a life line ends. `unknown` stops at the last thing on record. */
export type LifeEnd = "died" | "living" | "unknown";

export interface GraphPerson {
  id: string;
  member: Member;
  name: string;
  firstName: string;
  /** Surname at birth: the birth name where one is recorded. */
  birthSurname: string;
  /** First name with the surname at birth, as pedigrees name people. */
  birthName: string;
  gender: Gender;
  /** Decimal years, e.g. 1904.5 for mid-1904. `null` without a birth date. */
  birth: number | null;
  end: number | null;
  endKind: LifeEnd;
  /** Paternal and maternal slot, as far as the parents are loaded. */
  parents: [string | null, string | null];
  /** Children in birth order, undated ones last. */
  children: string[];
  /** The family this person was born into. */
  origin: string | null;
  /** The families this person is a parent or partner in, in time order. */
  families: string[];
}

/** One or two partners with their children. */
export interface GraphFamily {
  id: string;
  partners: string[];
  children: string[];
  /** Year the couple came together: their marriage event, else first child. */
  start: number | null;
  startKind: "marriage" | "first-child" | null;
  /** Year of a recorded divorce. */
  divorced: number | null;
}

export interface FamilyGraph {
  people: Map<string, GraphPerson>;
  families: Map<string, GraphFamily>;
  /** The present as a decimal year; living people's lines end here. */
  now: number;
}

/**
 * A partial date (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`) as a decimal year. Vague
 * dates land in the middle of what they cover.
 */
export function toDecimalYear(value: string | null | undefined): number | null {
  const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(value ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  if (!match[2]) return year + 0.5;
  const month = Number(match[2]) - 1;
  const day = match[3] ? Number(match[3]) : 15;
  return year + (month + (day - 1) / 31) / 12;
}

// Nobody on record has lived longer. Someone older without a death date is
// not alive today; the record just doesn't say when they died.
const MAX_LIFESPAN = 115;

function byYear(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

export function buildFamilyGraph(
  members: Member[],
  events: Event[],
  now: Date = new Date(),
): FamilyGraph {
  const nowYear =
    now.getFullYear() + (now.getMonth() + (now.getDate() - 1) / 31) / 12;
  const people = new Map<string, GraphPerson>();
  for (const member of members) {
    const birthSurname = (member.maidenName || member.lastName || "").trim();
    people.set(member.id, {
      id: member.id,
      member,
      name: [member.firstName, member.lastName].filter(Boolean).join(" "),
      firstName: member.firstName || member.lastName,
      birthSurname,
      birthName: [member.firstName, birthSurname].filter(Boolean).join(" "),
      gender: member.gender,
      birth: toDecimalYear(member.date.birth),
      end: null,
      endKind: "unknown",
      parents: [null, null],
      children: [],
      origin: null,
      families: [],
    });
  }

  const families = new Map<string, GraphFamily>();
  const familyOf = (partners: string[]): GraphFamily => {
    const id =
      partners.length === 2
        ? memberPairKey(partners[0], partners[1])
        : partners[0];
    let family = families.get(id);
    if (!family) {
      family = {
        id,
        partners,
        children: [],
        start: null,
        startKind: null,
        divorced: null,
      };
      families.set(id, family);
      for (const partner of partners) people.get(partner)!.families.push(id);
    }
    return family;
  };

  const loaded = (id: string | null) => (id && people.has(id) ? id : null);
  for (const person of people.values()) {
    const { paternalParent, maternalParent } = person.member.parents;
    person.parents = [loaded(paternalParent), loaded(maternalParent)];
    const parents = person.parents.filter((id): id is string => id !== null);
    if (parents.length === 0) continue;
    const family = familyOf(parents);
    family.children.push(person.id);
    person.origin = family.id;
    for (const parent of parents) people.get(parent)!.children.push(person.id);
  }
  for (const member of members) {
    for (const relation of member.relations ?? []) {
      if (!COUPLE_RELATION_TYPES.has(relation.relationType)) continue;
      const { fromMemberId: a, toMemberId: b } = relation;
      if (a !== b && people.has(a) && people.has(b)) familyOf([a, b]);
    }
  }

  const birthOrder = (a: string, b: string) =>
    byYear(people.get(a)!.birth, people.get(b)!.birth);
  for (const person of people.values()) person.children.sort(birthOrder);

  const coupleYears = coupleEventYears(events, people, families);
  for (const family of families.values()) {
    family.children.sort(birthOrder);
    const years = coupleYears.get(family.id);
    const firstChild = family.children[0];
    const firstBirth = firstChild ? people.get(firstChild)!.birth : null;
    family.divorced = years?.divorce ?? null;
    if (years?.marriage !== undefined) {
      family.start = years.marriage;
      family.startKind = "marriage";
    } else if (firstBirth !== null) {
      family.start = firstBirth;
      family.startKind = "first-child";
    }
  }

  for (const person of people.values()) {
    person.families.sort((a, b) =>
      byYear(families.get(a)!.start, families.get(b)!.start),
    );
    setLifeEnd(person, people, families, nowYear);
  }

  return { people, families, now: nowYear };
}

/**
 * Marriage and divorce years per couple. Couples carry no dates themselves,
 * so they come from events: one linked to both partners, or one linked to a
 * single person who only ever had one partner.
 */
function coupleEventYears(
  events: Event[],
  people: Map<string, GraphPerson>,
  families: Map<string, GraphFamily>,
): Map<string, { marriage?: number; divorce?: number }> {
  const years = new Map<string, { marriage?: number; divorce?: number }>();
  for (const event of events) {
    const type = event.eventType.toLowerCase();
    if (type !== "marriage" && type !== "divorce") continue;
    const year = toDecimalYear(event.date);
    if (year === null) continue;
    const linked = new Set(
      event.linkedMemberIds.filter((id) => people.has(id)),
    );
    const couples = new Set<string>();
    for (const id of linked) {
      const own = people
        .get(id)!
        .families.filter((f) => families.get(f)!.partners.length === 2);
      const shared = own.filter((f) =>
        families.get(f)!.partners.every((partner) => linked.has(partner)),
      );
      if (shared.length > 0) shared.forEach((f) => couples.add(f));
      else if (linked.size === 1 && own.length === 1) couples.add(own[0]);
    }
    for (const couple of couples) {
      const entry = years.get(couple) ?? {};
      entry[type] = Math.min(entry[type] ?? Infinity, year);
      years.set(couple, entry);
    }
  }
  return years;
}

function setLifeEnd(
  person: GraphPerson,
  people: Map<string, GraphPerson>,
  families: Map<string, GraphFamily>,
  now: number,
) {
  const death = toDecimalYear(person.member.date.death);
  if (death !== null) {
    person.end = Math.max(death, person.birth ?? death);
    person.endKind = "died";
    return;
  }
  if (person.birth === null) return;
  if (!isDeceased(person.member) && now - person.birth <= MAX_LIFESPAN) {
    person.end = now;
    person.endKind = "living";
    return;
  }
  // Known to be dead, but not since when: stop at the last trace of them.
  const traces = [person.birth];
  for (const id of person.children) {
    const birth = people.get(id)!.birth;
    if (birth !== null) traces.push(birth);
  }
  for (const id of person.families) {
    const start = families.get(id)!.start;
    if (start !== null) traces.push(start);
  }
  person.end = Math.min(now, Math.max(...traces));
}

/** A person whose life can be drawn on a time axis. */
export type DatedPerson = GraphPerson & { birth: number; end: number };

export function isDated(person: GraphPerson): person is DatedPerson {
  return person.birth !== null && person.end !== null;
}

export function isAliveIn(person: DatedPerson, year: number): boolean {
  return Math.floor(person.birth) <= year && Math.floor(person.end) >= year;
}

/** The other partners of `personId`, in the order they came together. */
export function partnersOf(graph: FamilyGraph, personId: string): string[] {
  const person = graph.people.get(personId);
  if (!person) return [];
  return person.families.flatMap((id) =>
    graph.families.get(id)!.partners.filter((partner) => partner !== personId),
  );
}

/** A person with their parents, partners and children. */
export function closestRelatives(
  graph: FamilyGraph,
  personId: string,
): Set<string> {
  const person = graph.people.get(personId);
  if (!person) return new Set();
  return new Set([
    personId,
    ...person.parents.filter((id): id is string => id !== null),
    ...partnersOf(graph, personId),
    ...person.children,
  ]);
}

/** Every ancestor of `personId`, with how many generations up they are. */
export function ancestorsOf(
  graph: FamilyGraph,
  personId: string,
): Map<string, number> {
  const depths = new Map<string, number>();
  let level = [personId];
  for (let depth = 1; level.length > 0; depth++) {
    const next: string[] = [];
    for (const id of level) {
      for (const parent of graph.people.get(id)?.parents ?? []) {
        if (!parent || parent === personId || depths.has(parent)) continue;
        depths.set(parent, depth);
        next.push(parent);
      }
    }
    level = next;
  }
  return depths;
}

/**
 * Who a chart is about until the user picks someone: the person with the most
 * known ancestors, and among equals the youngest.
 */
export function defaultFocus(graph: FamilyGraph): string | null {
  let best: GraphPerson | null = null;
  let bestCount = -1;
  for (const person of graph.people.values()) {
    const count = ancestorsOf(graph, person.id).size;
    const younger = (person.birth ?? -Infinity) > (best?.birth ?? -Infinity);
    if (count > bestCount || (count === bestCount && younger)) {
      best = person;
      bestCount = count;
    }
  }
  return best?.id ?? null;
}

/**
 * Generation numbers relative to `focusId` (0): parents are one less,
 * children one more, partners and siblings the same. People who aren't
 * connected to the focus person have none.
 */
export function generationsFrom(
  graph: FamilyGraph,
  focusId: string,
): Map<string, number> {
  const generations = new Map<string, number>();
  if (!graph.people.has(focusId)) return generations;
  generations.set(focusId, 0);
  const queue = [focusId];
  for (let i = 0; i < queue.length; i++) {
    const person = graph.people.get(queue[i])!;
    const own = generations.get(person.id)!;
    const visit = (id: string | null, generation: number) => {
      if (!id || generations.has(id)) return;
      generations.set(id, generation);
      queue.push(id);
    };
    person.parents.forEach((id) => visit(id, own - 1));
    partnersOf(graph, person.id).forEach((id) => visit(id, own));
    person.children.forEach((id) => visit(id, own + 1));
    if (person.origin) {
      const siblings = graph.families.get(person.origin)!.children;
      siblings.forEach((id) => visit(id, own));
    }
  }
  return generations;
}

/** The four sides of a family, one per grandparent, and where they meet. */
export const BRANCH_KEYS = ["a", "b", "c", "d"] as const;
export type BranchKey = (typeof BRANCH_KEYS)[number];
export type Branch = BranchKey | "joined";

export interface Branches {
  /** The grandparent (or parent, where those are unknown) heading each side. */
  heads: Partial<Record<BranchKey, string>>;
  branchOf: (personId: string) => Branch;
}

/**
 * Splits the family into the sides of the focus person's four grandparents.
 * Each side spreads out from its grandparent but not across that
 * grandparent's own marriage, where two sides meet.
 */
export function branchesFrom(graph: FamilyGraph, focusId: string): Branches {
  const parentsOf = (id: string | null) =>
    (id && graph.people.get(id)?.parents) || [null, null];
  const heads: Partial<Record<BranchKey, string>> = {};
  parentsOf(focusId).forEach((parent, side) => {
    const grandparents = parentsOf(parent);
    const [first, second] = side === 0 ? ["a", "b"] : ["c", "d"];
    if (grandparents[0]) heads[first as BranchKey] = grandparents[0];
    if (grandparents[1]) heads[second as BranchKey] = grandparents[1];
    if (parent && !grandparents[0] && !grandparents[1]) {
      heads[first as BranchKey] = parent;
    }
  });

  const branches = new Map<string, Branch>();
  const headIds = new Set(Object.values(heads));
  // Walk all sides in step, so a person related to two of them goes to the
  // nearer one rather than to whichever side is walked first.
  const queue: { id: string; branch: BranchKey }[] = [];
  const visit = (id: string | null, branch: BranchKey) => {
    if (!id || branches.has(id)) return;
    branches.set(id, branch);
    queue.push({ id, branch });
  };
  branches.set(focusId, "joined");
  for (const key of BRANCH_KEYS) visit(heads[key] ?? null, key);
  for (let i = 0; i < queue.length; i++) {
    const { id, branch } = queue[i];
    const person = graph.people.get(id)!;
    person.parents.forEach((parent) => visit(parent, branch));
    if (person.origin) {
      const siblings = graph.families.get(person.origin)!.children;
      siblings.forEach((sibling) => visit(sibling, branch));
    }
    if (headIds.has(id)) continue;
    partnersOf(graph, id).forEach((partner) => visit(partner, branch));
    person.children.forEach((child) => visit(child, branch));
  }
  return { heads, branchOf: (id) => branches.get(id) ?? "joined" };
}
