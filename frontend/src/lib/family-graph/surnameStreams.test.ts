import { describe, expect, it } from "vitest";
import { FAMILY_NOW, makeMember } from "@/test/family";
import { buildFamilyGraph, isAliveIn, isDated } from "./familyGraph";
import { surnameStreams } from "./surnameStreams";

function family(sizes: number[]) {
  const members = sizes.flatMap((size, group) =>
    Array.from({ length: size }, (_, i) =>
      makeMember(`${group}-${i}`, {
        lastName: String.fromCharCode(65 + group),
        birth: String(1920 + ((i * 3 + group) % 40)),
        death: String(1980 + ((i + group * 11) % 40)),
      }),
    ),
  );
  return buildFamilyGraph(members, [], FAMILY_NOW);
}

describe("adaptive surname bands", () => {
  it("uses fewer bands when the leading names already cover the tree", () => {
    const result = surnameStreams(family([45, 35, 10, 5, 5]), 12);
    expect(result.bands.map((b) => b.surname)).toEqual(["A", null, "B"]);
    expect(result.coverage).toEqual({
      shown: 2,
      distinct: 5,
      represented: 80,
      total: 100,
    });
    const dominant = surnameStreams(family([90, ...Array(10).fill(1)]), 12);
    expect(dominant.bands.map((b) => b.surname)).toEqual(["A", null]);
  });

  it("keeps equally common names together and avoids a one-name remainder", () => {
    const ties = surnameStreams(family([2, 2, 2, 2, 2, 2, 2, 2, 2]), 12);
    expect(ties.bands.map((b) => b.surname)).toEqual([
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
      "G",
      "H",
      "I",
    ]);
    expect(ties.coverage).toBeUndefined();
    const last = surnameStreams(family([6, 3, 1]), 5);
    expect(last.bands.map((b) => b.surname)).toEqual(["A", "B", "C"]);
  });

  it("reserves room for Other and preserves the same leading colours at different widths", () => {
    const tree = family([8, 7, 4, 4, 4, 3, 3, 3, 3, 2, 2, 2, 2, 1, 1]);
    const wide = surnameStreams(tree, 12);
    const narrow = surnameStreams(tree, 6);
    expect(wide.coverage).toMatchObject({
      shown: 9,
      represented: 39,
      total: 49,
    });
    expect(narrow.coverage).toMatchObject({
      shown: 5,
      represented: 27,
      total: 49,
    });
    expect(narrow.bands).toHaveLength(6);
    for (const band of narrow.bands.filter((b) => b.surname !== null)) {
      expect(wide.bands.find((b) => b.surname === band.surname)).toEqual(band);
    }
    expect(wide.bands.findIndex((b) => b.surname === null)).toBe(3);
  });

  it("preserves inclusive yearly counts, including single-year lives, in every grouping", () => {
    const people = Array.from({ length: 35 }, (_, i) =>
      makeMember(String(i), {
        birth: String(1900 + i),
        death: String(1900 + i + (i % 9)),
        lastName: String(i % 13),
      }),
    );
    people.push(
      makeMember("undated"),
      makeMember("no-name", { birth: "1950", lastName: "" }),
    );
    const tree = buildFamilyGraph(people, [], FAMILY_NOW);
    const dated = [...tree.people.values()]
      .filter(isDated)
      .filter((p) => p.birthSurname);
    for (const capacity of [5, 9, 12]) {
      const { years, bands, missing, coverage } = surnameStreams(
        tree,
        capacity,
      );
      expect(missing).toBe(2);
      expect(coverage?.total).toBe(35);
      const included = new Set(bands.map((b) => b.surname));
      for (const band of bands) {
        const members = dated.filter((person) =>
          band.surname === null
            ? !included.has(person.birthSurname)
            : person.birthSurname === band.surname,
        );
        expect(band.counts).toEqual(
          years.map(
            (year) =>
              members.filter((person) => isAliveIn(person, year)).length,
          ),
        );
      }
    }
  });
});
