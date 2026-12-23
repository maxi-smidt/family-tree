import {
  generationsFrom,
  type FamilyGraph,
  type GraphPerson,
} from "./familyGraph";
import { median } from "./scales";

export const GENERATION_MEASURES = [
  "age-at-death",
  "age-at-first-child",
  "children",
] as const;
export type GenerationMeasure = (typeof GENERATION_MEASURES)[number];

export interface GenerationRow {
  /** 1 is the oldest generation in the workspace. */
  number: number;
  /** Birth years covered, from everyone dated in the generation. */
  bornFrom: number | null;
  bornTo: number | null;
  /** In ascending order of value. */
  values: { person: GraphPerson; value: number }[];
  median: number;
}

function measure(
  graph: FamilyGraph,
  person: GraphPerson,
  kind: GenerationMeasure,
): number | null {
  if (kind === "age-at-death") {
    if (person.endKind !== "died" || person.birth === null) return null;
    return Math.floor(person.end! - person.birth);
  }
  if (person.children.length === 0) return null;
  if (kind === "age-at-first-child") {
    const firstBirth = graph.people.get(person.children[0])!.birth;
    if (person.birth === null || firstBirth === null) return null;
    const age = Math.floor(firstBirth - person.birth);
    return age > 0 ? age : null;
  }
  // Living parents may still have more children.
  return person.endKind === "living" ? null : person.children.length;
}

/** One row per generation that has anyone to show, oldest first. */
export function generationStats(
  graph: FamilyGraph,
  focusId: string,
  kind: GenerationMeasure,
): GenerationRow[] {
  const generations = generationsFrom(graph, focusId);
  const oldest = Math.min(...generations.values());
  const byGeneration = new Map<number, GraphPerson[]>();
  for (const [id, generation] of generations) {
    const people = byGeneration.get(generation) ?? [];
    people.push(graph.people.get(id)!);
    byGeneration.set(generation, people);
  }
  const rows: GenerationRow[] = [];
  for (const generation of [...byGeneration.keys()].sort((a, b) => a - b)) {
    const people = byGeneration.get(generation)!;
    const values = people
      .map((person) => ({ person, value: measure(graph, person, kind) }))
      .filter((v): v is { person: GraphPerson; value: number } => {
        return v.value !== null;
      })
      .sort((a, b) => a.value - b.value);
    if (values.length === 0) continue;
    const births = people
      .map((person) => person.birth)
      .filter((birth): birth is number => birth !== null)
      .map(Math.floor);
    rows.push({
      number: generation - oldest + 1,
      bornFrom: births.length > 0 ? Math.min(...births) : null,
      bornTo: births.length > 0 ? Math.max(...births) : null,
      values,
      median: median(values.map((v) => v.value))!,
    });
  }
  return rows;
}
