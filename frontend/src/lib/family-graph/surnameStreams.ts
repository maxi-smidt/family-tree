import { isDated, type FamilyGraph } from "./familyGraph";

// Count each person once, regardless of lifespan or the year under the cursor.
const COVERAGE_TARGET = 0.8;

export interface SurnameBand {
  /** `null` is the band of all other surnames. */
  surname: string | null;
  /** Colour slot by frequency, fixed for the whole timeline. */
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
  /** Only present when some surnames share a band. */
  coverage?: {
    shown: number;
    distinct: number;
    represented: number;
    total: number;
  };
}

/** Stop at roughly 80% of the people. Include ties where possible and
 * never disguise one remaining surname as "Other". */
function chooseNames(
  ranked: [string, number][],
  total: number,
  maxBands: number,
) {
  // When the whole list cannot fit, reserve one slot for the combined band.
  const capacity = ranked.length > maxBands ? maxBands - 1 : ranked.length;
  const target = Math.round(total * COVERAGE_TARGET);
  let shown = 0;
  let represented = 0;
  while (shown < capacity) {
    const next = ranked[shown][1];
    const tied = shown > 0 && next === ranked[shown - 1][1];
    const last = shown === ranked.length - 1;
    if (represented >= target && !tied && !last) break;
    represented += next;
    shown++;
  }
  return { shown, represented };
}

export function surnameStreams(
  graph: FamilyGraph,
  maxBands = Infinity,
): SurnameStreams {
  const people = [...graph.people.values()]
    .filter(isDated)
    .filter((person) => person.birthSurname);
  const missing = graph.people.size - people.length;
  if (people.length === 0) return { years: [], bands: [], missing };

  const totals = new Map<string, number>();
  for (const { birthSurname } of people) {
    totals.set(birthSurname, (totals.get(birthSurname) ?? 0) + 1);
  }
  const ranked = [...totals].sort(
    ([a, m], [b, n]) => n - m || a.localeCompare(b),
  );
  const { shown, represented } = chooseNames(
    ranked,
    people.length,
    Math.max(3, Math.floor(maxBands)),
  );
  const from = Math.floor(Math.min(...people.map((person) => person.birth)));
  const to = Math.floor(graph.now);
  const years = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const named = new Map(
    ranked.slice(0, shown).map(([name], index) => [name, index]),
  );
  const hasOther = shown < ranked.length;

  // Record births and the first year after each lifetime, then accumulate.
  // This keeps the cost linear in people plus the plotted band/year pairs.
  const series = Array.from({ length: shown + Number(hasOther) }, () =>
    years.map(() => 0),
  );
  for (const person of people) {
    const counts = series[named.get(person.birthSurname) ?? shown];
    const start = Math.floor(person.birth) - from;
    const end = Math.floor(person.end) - from;
    if (start > end || start >= years.length) continue;
    counts[start]++;
    if (end + 1 < years.length) counts[end + 1]--;
  }
  const bands = series.map((counts, i): SurnameBand => {
    for (let j = 1; j < counts.length; j++) counts[j] += counts[j - 1];
    const count = Math.max(...counts);
    return {
      surname: i === shown ? null : ranked[i][0],
      slot: i === shown ? null : i,
      counts,
      peak: { year: years[counts.indexOf(count)], count },
    };
  });
  if (!hasOther) return { years, bands, missing };

  // Balance the two sides of the neutral band by people, not by the number
  // of surnames. Keep the order and colour of each named band stable.
  const other = bands.pop()!;
  let split = 1,
    above = ranked[0][1];
  while (split < shown - 1 && 2 * above + ranked[split][1] <= represented) {
    above += ranked[split][1];
    split++;
  }
  bands.splice(split, 0, other);
  return {
    years,
    bands,
    missing,
    coverage: {
      shown,
      distinct: ranked.length,
      represented,
      total: people.length,
    },
  };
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
