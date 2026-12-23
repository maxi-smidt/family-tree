import { describe, expect, it } from "vitest";
import {
  FAMILY,
  FAMILY_EVENTS,
  FAMILY_NOW,
  makeEvent,
  makeMember,
} from "@/test/family";
import {
  ancestorsOf,
  branchesFrom,
  buildFamilyGraph,
  defaultFocus,
  generationsFrom,
  partnersOf,
  toDecimalYear,
} from "./familyGraph";

const graph = buildFamilyGraph(FAMILY, FAMILY_EVENTS, FAMILY_NOW);
const familyOf = (id: string, from = graph) =>
  from.families.get(from.people.get(id)!.families[0])!;

describe("toDecimalYear", () => {
  it("puts vague dates into the middle of what they cover", () => {
    expect(toDecimalYear("1904")).toBe(1904.5);
    expect(toDecimalYear("1904-01")).toBeCloseTo(1904.04, 2);
    expect(toDecimalYear("1904-12-31")).toBeCloseTo(1905, 1);
  });

  it("knows no year without one", () => {
    expect(toDecimalYear(null)).toBeNull();
    expect(toDecimalYear("")).toBeNull();
  });
});

describe("buildFamilyGraph", () => {
  it("dates a couple by their marriage, else by their first child", () => {
    expect(familyOf("Karl")).toMatchObject({
      partners: ["Karl", "Eva"],
      children: ["Max", "Mia"],
      start: 1960.5,
      startKind: "marriage",
    });
    expect(familyOf("Josef")).toMatchObject({
      start: 1930.5,
      startKind: "first-child",
    });
  });

  it("reads a marriage linked to one person with one partner", () => {
    const events = [makeEvent("marriage", "1928", ["Anna"])];
    const own = buildFamilyGraph(FAMILY, events, FAMILY_NOW);
    expect(familyOf("Josef", own).start).toBe(1928.5);
  });

  it("does not guess whose marriage it was with several partners", () => {
    const again = [
      ...FAMILY,
      makeMember("Lena", { birth: "1972", father: "Karl", mother: "Rita" }),
      makeMember("Rita", { birth: "1940" }),
    ];
    const events = [makeEvent("marriage", "1971", ["Karl"])];
    const own = buildFamilyGraph(again, events, FAMILY_NOW);
    expect(partnersOf(own, "Karl")).toEqual(["Eva", "Rita"]);
    for (const id of own.people.get("Karl")!.families) {
      expect(own.families.get(id)!.startKind).toBe("first-child");
    }
  });

  it("makes couples without children from their relation", () => {
    const relations = [
      { fromMemberId: "a", toMemberId: "b", relationType: "married" },
    ];
    const own = buildFamilyGraph(
      [makeMember("a", { relations }), makeMember("b", { relations })],
      [],
      FAMILY_NOW,
    );
    expect(own.families.size).toBe(1);
    expect(partnersOf(own, "a")).toEqual(["b"]);
  });

  it("ends lives at the death, today, or the last trace", () => {
    const people = [
      ...FAMILY,
      makeMember("Old", { birth: "1850" }),
      makeMember("Gone", { birth: "1950", deceased: true }),
      makeMember("Kid", { birth: "1980", father: "Gone" }),
    ];
    const own = buildFamilyGraph(people, [], FAMILY_NOW).people;
    expect(own.get("Karl")).toMatchObject({ end: 2000.5, endKind: "died" });
    expect(own.get("Mia")).toMatchObject({ end: 2026, endKind: "living" });
    expect(own.get("Old")).toMatchObject({ end: 1850.5, endKind: "unknown" });
    expect(own.get("Gone")).toMatchObject({ end: 1980.5, endKind: "unknown" });
    expect(own.get("Jan")).toMatchObject({ birth: null, end: null });
  });

  it("ignores parents who aren't loaded", () => {
    const own = buildFamilyGraph([makeMember("a", { father: "x" })], []);
    expect(own.people.get("a")).toMatchObject({
      parents: [null, null],
      origin: null,
    });
  });
});

describe("walking the graph", () => {
  it("counts ancestors by generation and survives a loop in the data", () => {
    expect(ancestorsOf(graph, "Mia")).toEqual(
      new Map([
        ["Karl", 1],
        ["Eva", 1],
        ["Josef", 2],
        ["Anna", 2],
        ["Jan", 2],
        ["Marie", 2],
      ]),
    );
    const loop = buildFamilyGraph(
      [makeMember("a", { father: "b" }), makeMember("b", { father: "a" })],
      [],
    );
    expect([...ancestorsOf(loop, "a").keys()]).toEqual(["b"]);
  });

  it("starts with the youngest of those with the most ancestors", () => {
    expect(defaultFocus(graph)).toBe("Mia");
    expect(defaultFocus(buildFamilyGraph([], []))).toBeNull();
  });

  it("numbers generations from the focus person", () => {
    const generations = generationsFrom(graph, "Mia");
    expect(generations.get("Max")).toBe(0);
    expect(generations.get("Rosa")).toBe(-1);
    expect(generations.get("Jan")).toBe(-2);
  });

  it("splits the family by grandparent", () => {
    const { heads, branchOf } = branchesFrom(graph, "Mia");
    expect(heads).toEqual({ a: "Josef", b: "Anna", c: "Jan", d: "Marie" });
    expect(branchOf("Anna")).toBe("b");
    expect(branchOf("Marie")).toBe("d");
    // Both sides of the family meet in these.
    for (const id of ["Karl", "Rosa", "Max", "Mia"]) {
      expect(branchOf(id)).toBe("joined");
    }
  });
});
