import { isAliveIn, isDated, type FamilyGraph } from "./familyGraph";

/** How many surnames get a band of their own; the rest share one. */
export const NAMED_BANDS = 4;

export interface SurnameBand {
  /** `null` is the band of all other surnames. */
  surname: string | null;
  /** Colour slot: 0–3 by size, fixed for the whole chart. */
  slot: number | null;
  /** Living people per entry of `years`. */
  counts: number[];
  peak: { year: number; count: number };
}

export interface SurnameStreams {
  years: number[];
  /** Top to bottom, the shared band in the middle. */
  bands: SurnameBand[];
  /** People left out: no birth year, or no surname. */
  missing: number;
}

export function surnameStreams(graph: FamilyGraph): SurnameStreams {
  const people = [...graph.people.values()]
    .filter(isDated)
    .filter((person) => person.birthSurname);
  const missing = graph.people.size - people.length;
  if (people.length === 0) return { years: [], bands: [], missing };

  const totals = new Map<string, number>();
  for (const { birthSurname } of people) {
    totals.set(birthSurname, (totals.get(birthSurname) ?? 0) + 1);
  }
  const named = [...totals]
    .sort(([a, m], [b, n]) => n - m || a.localeCompare(b))
    .slice(0, NAMED_BANDS)
    .map(([surname]) => surname);

  const from = Math.floor(Math.min(...people.map((person) => person.birth)));
  const to = Math.floor(graph.now);
  const years = Array.from({ length: to - from + 1 }, (_, i) => from + i);

  const band = (surname: string | null, slot: number | null): SurnameBand => {
    const own = people.filter((person) =>
      surname === null
        ? !named.includes(person.birthSurname)
        : person.birthSurname === surname,
    );
    const counts = years.map(
      (year) => own.filter((person) => isAliveIn(person, year)).length,
    );
    const count = Math.max(...counts);
    return {
      surname,
      slot,
      counts,
      peak: { year: years[counts.indexOf(count)], count },
    };
  };
  const bands = named.map((surname, slot) => band(surname, slot));
  if (totals.size > named.length) {
    bands.splice(Math.ceil(bands.length / 2), 0, band(null, null));
  }
  return { years, bands, missing };
}

/** Averages each count with its neighbours, so single births don't jag. */
export function smoothCounts(counts: number[], radius: number): number[] {
  return counts.map((_, i) => {
    let sum = 0;
    for (let j = i - radius; j <= i + radius; j++) {
      sum += counts[Math.max(0, Math.min(counts.length - 1, j))];
    }
    return sum / (2 * radius + 1);
  });
}
