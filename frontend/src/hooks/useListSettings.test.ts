import { beforeEach, describe, expect, it } from "vitest";
import {
  migrateListSettings,
  normalizeOrder,
  useListSettings,
} from "./useListSettings";

describe("useListSettings", () => {
  beforeEach(() =>
    useListSettings.setState(useListSettings.getInitialState(), true),
  );

  it("puts pinned columns first and appends columns it doesn't know yet", () => {
    const order = normalizeOrder(["birth", "name", "death"], ["death"]);
    expect(order.slice(0, 3)).toEqual(["death", "birth", "name"]);
    expect(order).toContain("generation");
  });

  it("doesn't move a column past the pinned ones", () => {
    const { moveColumn } = useListSettings.getState();
    const before = useListSettings.getState().order;
    moveColumn("lifespan", "up");
    expect(useListSettings.getState().order).toEqual(before);
    moveColumn("lifespan", "down");
    expect(useListSettings.getState().order.slice(0, 3)).toEqual([
      "name",
      "birth",
      "lifespan",
    ]);
  });

  it("keeps the saved columns of v2 and starts with Generation hidden", () => {
    const migrated = migrateListSettings(
      { order: ["birth", "name"], hidden: ["photo"], pageSize: 50 },
      2,
    );
    expect(migrated).toMatchObject({
      order: ["birth", "name"],
      hidden: ["photo", "generation"],
      pageSize: 50,
      pinned: ["name"],
      groupBy: null,
    });
  });

  it("resets the columns but not the grouping or page size", () => {
    useListSettings.setState({
      sizing: { name: 400 },
      pinned: [],
      groupBy: "lastName",
      pageSize: 50,
    });
    useListSettings.getState().reset();
    expect(useListSettings.getState()).toMatchObject({
      sizing: {},
      pinned: ["name"],
      groupBy: "lastName",
      pageSize: 50,
    });
  });
});
