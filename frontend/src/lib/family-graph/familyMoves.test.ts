import { describe, expect, it } from "vitest";
import { FAMILY, makeMember } from "@/test/family";
import {
  arcHeading,
  arcPoints,
  familyMoves,
  lineageOf,
  type Coordinate,
} from "./familyMoves";

const PLACES: Record<string, Coordinate> = {
  Linz: { lat: 48.31, lon: 14.29 },
  "Linz an der Donau": { lat: 48.311, lon: 14.289 },
  Wels: { lat: 48.16, lon: 14.02 },
  Brno: { lat: 49.2, lon: 16.61 },
  Wien: { lat: 48.21, lon: 16.37 },
};
const locate = (location: string) => PLACES[location] ?? null;

describe("familyMoves", () => {
  it("links each parent's birthplace with the child's", () => {
    const { moves, comparable, moved } = familyMoves(FAMILY, locate);
    expect(
      moves.map((move) => [
        `${move.from.name}-${move.to.name}`,
        move.children.map((child) => child.id),
      ]),
    ).toEqual([
      ["Wels-Linz", ["Karl"]],
      ["Brno-Linz", ["Max"]],
      ["Linz-Wien", ["Mia"]],
      ["Brno-Wien", ["Mia"]],
    ]);
    // Eva's parents have no birthplace, and Rosa has none herself.
    expect(comparable).toBe(3);
    expect(moved).toBe(3);
  });

  it("doesn't take two spellings of a place for a move", () => {
    const people = [
      makeMember("a", { birthplace: "Linz" }),
      makeMember("b", { birthplace: "Linz an der Donau", father: "a" }),
    ];
    expect(familyMoves(people, locate)).toEqual({
      moves: [],
      comparable: 1,
      moved: 0,
    });
  });

  it("only counts the children asked for", () => {
    const until1965 = familyMoves(
      FAMILY,
      locate,
      (_, year) => year !== null && year <= 1965,
    );
    expect(until1965.moves.map((move) => move.latestYear)).toEqual([
      1930, 1962,
    ]);
    expect(until1965.comparable).toBe(2);
  });

  it("gathers siblings on one move, undated ones first", () => {
    const people = [
      makeMember("a", { birthplace: "Linz" }),
      makeMember("b", { birthplace: "Wien", father: "a", birth: "1950" }),
      makeMember("c", { birthplace: "Wien", father: "a", birth: "1940" }),
      makeMember("d", { birthplace: "Wien", father: "a" }),
    ];
    const { moves } = familyMoves(people, locate);
    expect(moves).toHaveLength(1);
    expect(moves[0].children.map((child) => child.id)).toEqual(["d", "c", "b"]);
    expect(moves[0].latestYear).toBe(1950);
  });
});

describe("lineageOf", () => {
  it("is ancestors and descendants, without siblings or partners", () => {
    expect([...lineageOf(FAMILY, "Karl")].sort()).toEqual([
      "Anna",
      "Josef",
      "Karl",
      "Max",
      "Mia",
    ]);
  });
});

describe("arcs", () => {
  it("run from place to place and bow to the left", () => {
    const points = arcPoints(PLACES.Linz, PLACES.Wien);
    expect(points[0][0]).toBeCloseTo(PLACES.Linz.lat);
    expect(points[0][1]).toBeCloseTo(PLACES.Linz.lon);
    expect(points[points.length - 1][0]).toBeCloseTo(PLACES.Wien.lat);
    expect(points[16][0]).toBeGreaterThan(PLACES.Linz.lat);
  });

  it("point the way they go", () => {
    const origin = { lat: 0, lon: 0 };
    expect(arcHeading(origin, { lat: 0, lon: 10 })).toBeCloseTo(0);
    expect(arcHeading(origin, { lat: 10, lon: 0 })).toBeCloseTo(-90);
    expect(arcHeading(origin, { lat: -10, lon: 0 })).toBeCloseTo(90);
  });
});
