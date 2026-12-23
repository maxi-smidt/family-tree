import { describe, expect, it } from "vitest";
import {
  DATABASE_MANAGEMENT_VIEW,
  SIDEBAR_VIEWS,
  TREE_VIEW,
  resolveTabs,
} from "./tabs";

describe("resolveTabs", () => {
  it("returns full default order when inputs are empty", () => {
    const { ordered, visible } = resolveTabs([], []);
    expect(ordered).toEqual([...SIDEBAR_VIEWS]);
    expect(visible).toEqual([...SIDEBAR_VIEWS]);
  });

  it("respects saved order and appends missing tabs", () => {
    const { ordered } = resolveTabs(["list-view", "tree-view"], []);
    expect(ordered[0]).toBe("list-view");
    expect(ordered[1]).toBe("tree-view");
    expect(ordered).toHaveLength(SIDEBAR_VIEWS.length);
  });

  it("drops unknown IDs from order", () => {
    const { ordered } = resolveTabs(["unknown-view", "tree-view"], []);
    expect(ordered).not.toContain("unknown-view");
    expect(ordered).toHaveLength(SIDEBAR_VIEWS.length);
  });

  it("hides tabs in the hidden list", () => {
    const { visible } = resolveTabs([], ["media-view", "timeline-view"]);
    expect(visible).not.toContain("media-view");
    expect(visible).not.toContain("timeline-view");
  });

  it("migrates the former Gallery and Documents tab preferences to Media", () => {
    const { ordered, visible } = resolveTabs(
      ["gallery-view", "documents-view", "tree-view"],
      ["gallery-view", "documents-view"],
    );

    expect(ordered.indexOf("media-view")).toBe(0);
    expect(visible).not.toContain("media-view");
  });

  it("ignores unknown IDs in hidden list", () => {
    const { visible } = resolveTabs([], ["not-a-tab"]);
    expect(visible).toEqual([...SIDEBAR_VIEWS]);
  });

  it("falls back to TREE_VIEW when all tabs are hidden", () => {
    const { visible } = resolveTabs([], [...SIDEBAR_VIEWS]);
    expect(visible).toEqual([TREE_VIEW]);
  });

  it("keeps the management page last by default", () => {
    const { ordered } = resolveTabs([], []);
    expect(ordered[ordered.length - 1]).toBe(DATABASE_MANAGEMENT_VIEW);
  });

  it("leaves the account pages of older preferences out of the sidebar", () => {
    const { ordered, visible } = resolveTabs(
      ["friends-view", "identity-links-view", "tree-view"],
      ["identity-links-view"],
    );
    expect(ordered[0]).toBe("tree-view");
    expect(ordered).toHaveLength(SIDEBAR_VIEWS.length);
    expect(visible).toEqual(ordered);
  });
});
