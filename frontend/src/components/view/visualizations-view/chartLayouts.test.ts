import { describe, expect, it } from "vitest";
import { branchesFrom, buildFamilyGraph } from "@/lib/family-graph/familyGraph";
import { fanLayout } from "@/lib/family-graph/fanLayout";
import { FAMILY, FAMILY_EVENTS, FAMILY_NOW } from "@/test/family";
import { dotPlot } from "./dotPlot";
import { fanLabel } from "./fanLabels";
import { buildGalaxy } from "./galaxyLayout";
import { galaxyLabels } from "./galaxyLabels";

const graph = buildFamilyGraph(FAMILY, FAMILY_EVENTS, FAMILY_NOW);

describe("generation dots", () => {
  it("expands the row for repeated values without hiding a person", () => {
    const { offsets, height, radius } = dotPlot(Array(64).fill(100));
    expect(new Set(offsets).size).toBe(64);
    expect(
      offsets.every((offset) => Math.abs(offset) + radius < height / 2),
    ).toBe(true);
  });

  it("reuses the middle of the row after a tight cluster", () => {
    const { offsets } = dotPlot([10, 11, 12, 100]);
    expect(offsets[0]).toBe(0);
    expect(offsets[1]).not.toBe(0);
    expect(offsets[3]).toBe(0);
  });
});

describe("chart labels", () => {
  it("keeps the names upright even at the ends of the fan", () => {
    const fan = fanLayout(graph, "Mia", 5);
    for (const cell of fan.cells) {
      const person = cell.personId ? graph.people.get(cell.personId)! : null;
      const label = fanLabel(cell, person, cell.ring * 80, 80);
      expect(label?.lines.length).toBeGreaterThan(0);
      expect(Math.abs(label!.rotation)).toBeLessThanOrEqual(90);
    }
  });

  it("moves a name away from nearby stars and prioritizes the selected one", () => {
    const { stars } = buildGalaxy(graph, branchesFrom(graph, "Mia"));
    const first = { ...stars[0], x: 100, y: 60 };
    const second = { ...stars[1], x: 100, y: 40 };
    const labels = galaxyLabels(
      [first, second],
      [first, second],
      200,
      130,
      () => 6,
      (name) => name.length * 7,
    );
    expect(labels[0].star).toBe(first);
    expect(labels[0].y).toBeGreaterThan(first.y);
    expect(labels).toHaveLength(2);
    expect(Math.abs(labels[0].y - labels[1].y)).toBeGreaterThanOrEqual(
      labels[0].h,
    );
  });
});
