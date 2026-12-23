import { describe, expect, it } from "vitest";
import {
  FAMILY,
  FAMILY_EVENTS,
  FAMILY_NOW,
  makeEvent,
  makeMember,
} from "@/test/family";
import { buildFamilyGraph, isDated } from "./familyGraph";
import { FAN_HALF_ANGLE, fanLayout } from "./fanLayout";
import { generationStats } from "./generationStats";
import { lifeStory } from "./lifeStory";
import { riverLayout, riverPath } from "./riverLayout";
import { linearScale } from "./scales";
import { smoothCounts, surnameStreams } from "./surnameStreams";

const graph = buildFamilyGraph(FAMILY, FAMILY_EVENTS, FAMILY_NOW);

describe("fanLayout", () => {
  it("shows one ring past the oldest known ancestors", () => {
    const fan = fanLayout(graph, "Mia", 5);
    expect(fan).toMatchObject({ rings: 3, known: 6, possible: 14 });
    expect(fanLayout(graph, "Mia", 2).rings).toBe(2);
  });

  it("puts the father's side first and fills each ring's angle", () => {
    const { cells } = fanLayout(graph, "Mia", 2);
    const ring = cells
      .filter((cell) => cell.ring === 2)
      .sort((a, b) => a.index - b.index);
    expect(ring.map((cell) => cell.personId)).toEqual([
      "Josef",
      "Anna",
      "Jan",
      "Marie",
    ]);
    expect(ring[0].startAngle).toBeCloseTo(-FAN_HALF_ANGLE);
    expect(ring[3].endAngle).toBeCloseTo(FAN_HALF_ANGLE);
  });

  it("leaves a gap for an unknown parent, but not beyond it", () => {
    const { cells } = fanLayout(graph, "Mia", 5);
    const gaps = cells.filter((cell) => cell.childId === "Jan");
    expect(gaps.map((cell) => cell.personId)).toEqual([null, null]);
    expect(cells.some((cell) => cell.ring === 4)).toBe(false);
  });
});

describe("riverLayout", () => {
  it("follows the direct line, and says who it can't draw", () => {
    const river = riverLayout(graph, "Mia", "direct");
    const ids = river.people.map((person) => person.id);
    expect(ids).toContain("Max");
    expect(ids).not.toContain("Rosa");
    expect(ids).not.toContain("Jan");
    expect(river.undated).toBe(1);
    expect(river.from).toBe(1900);
  });

  it("draws everyone once, with a couple between their families", () => {
    const { rows } = riverLayout(graph, "Mia", "everyone");
    const ids = rows.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("Rosa");
    const couple = ids.indexOf(graph.people.get("Mia")!.origin!);
    expect(ids.indexOf("Karl")).toBeLessThan(couple);
    expect(ids.indexOf("Eva")).toBeGreaterThan(couple);
  });

  it("runs a line from the parents over the marriage to the end", () => {
    const { rows } = riverLayout(graph, "Mia", "direct");
    const rowY = (row: { id: string }) => {
      const index = rows.findIndex(({ id }) => id === row.id);
      return index < 0 ? undefined : index * 10;
    };
    const karl = graph.people.get("Karl")!;
    if (!isDated(karl)) throw new Error("Karl has dates");
    const x = linearScale([1900, 2000], [0, 100]);
    const path = riverPath(graph, karl, x, rowY);
    const [family] = karl.families;
    expect(path.d.startsWith(`M30.5,${rowY({ id: karl.origin! })}`)).toBe(true);
    expect(path.endX).toBe(100.5);
    expect(Math.abs(path.endY - rowY({ id: family })!)).toBe(2);
  });
});

describe("surnameStreams", () => {
  it("counts the living by birth name", () => {
    const { years, bands, missing } = surnameStreams(graph);
    const hofer = bands.find((band) => band.surname === "Hofer")!;
    expect(years[0]).toBe(1900);
    expect(hofer.counts[years.indexOf(1935)]).toBe(3);
    expect(hofer.peak).toEqual({ year: 1970, count: 5 });
    expect(bands.map((band) => band.surname)).toContain("Leitner");
    expect(missing).toBe(1);
  });

  it("folds rare names into one band in the middle", () => {
    const people = ["A", "A", "B", "B", "C", "C", "D", "D", "E", "F"].map(
      (lastName, i) => makeMember(`${i}`, { lastName, birth: "2000" }),
    );
    const { bands } = surnameStreams(buildFamilyGraph(people, [], FAMILY_NOW));
    expect(bands.map((band) => band.surname)).toEqual([
      "A",
      "B",
      null,
      "C",
      "D",
    ]);
    expect(bands[2].peak.count).toBe(2);
  });

  it("has nothing to show without dates", () => {
    const empty = buildFamilyGraph([makeMember("a")], []);
    expect(surnameStreams(empty)).toEqual({ years: [], bands: [], missing: 1 });
  });

  it("smooths without running past the ends", () => {
    expect(smoothCounts([0, 3, 0], 1)).toEqual([1, 1, 1]);
  });
});

describe("generationStats", () => {
  it("compares ages at death, leaving out the living", () => {
    const rows = generationStats(graph, "Mia", "age-at-death");
    expect(rows.map((row) => row.number)).toEqual([1, 2]);
    expect(rows[0]).toMatchObject({ bornFrom: 1900, bornTo: 1912, median: 70 });
    expect(rows[1].values.map((v) => v.person.id)).toEqual(["Karl"]);
  });

  it("compares the age at the first child and the number of children", () => {
    const first = generationStats(graph, "Mia", "age-at-first-child");
    expect(first[1].values.map((v) => v.value)).toEqual([27, 32]);
    const children = generationStats(graph, "Mia", "children");
    // Eva is alive, and Jan's end isn't known.
    expect(children[1].values).toHaveLength(1);
    expect(children[1].median).toBe(2);
  });
});

describe("lifeStory", () => {
  const lineOf = (focus: string, id: string, events = FAMILY_EVENTS) =>
    lifeStory(
      buildFamilyGraph(FAMILY, events, FAMILY_NOW),
      focus,
      "close",
    )!.lines.find((line) => line.person.id === id);

  it("starts at the birth and only has people from that life", () => {
    const story = lifeStory(graph, "Mia", "close")!;
    expect(story).toMatchObject({ start: 1970.5, end: 2026 });
    const ids = story.lines.map((line) => line.person.id);
    // Josef died the year Mia was born, and nothing dates Jan.
    expect(ids).not.toContain("Josef");
    expect(ids).not.toContain("Jan");
    expect(ids).toEqual(
      expect.arrayContaining(["Mia", "Karl", "Eva", "Max", "Anna", "Marie"]),
    );
  });

  it("brings partners in when they marry and children when they're born", () => {
    expect(lineOf("Karl", "Eva")).toMatchObject({
      start: 1960.5,
      end: 2000.5,
      role: "partner",
      born: false,
    });
    expect(lineOf("Karl", "Mia")).toMatchObject({ start: 1970.5, born: true });
  });

  it("lets partners leave with a divorce", () => {
    const events = [
      ...FAMILY_EVENTS,
      makeEvent("divorce", "1980", ["Karl", "Eva"]),
    ];
    expect(lineOf("Karl", "Eva", events)).toMatchObject({
      end: 1980.5,
      ending: "left",
    });
  });

  it("twists couples around each other while they're together", () => {
    const { bonds } = lifeStory(graph, "Mia", "close")!;
    const parents = bonds.find(({ lines }) =>
      lines.every((line) => ["Karl", "Eva"].includes(line.person.id)),
    );
    expect(parents).toMatchObject({ start: 1970.5, end: 2000.5 });
  });

  it("widens to aunts, and has no story without a birth year", () => {
    const wide = lifeStory(graph, "Mia", "wide")!;
    expect(wide.lines.some((line) => line.person.id === "Rosa")).toBe(true);
    expect(lineOf("Mia", "Rosa")).toBeUndefined();
    expect(lifeStory(graph, "Jan", "close")).toBeNull();
  });
});
