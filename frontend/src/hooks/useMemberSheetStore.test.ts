import { afterEach, describe, expect, it } from "vitest";
import { useMemberSheetStore } from "./useMemberSheetStore";

afterEach(() => {
  useMemberSheetStore.setState({ openSheets: {} });
});

describe("useMemberSheetStore", () => {
  it("keeps open-sheet state scoped to its tree", () => {
    const { setOpenSheet, clearOpenSheet } = useMemberSheetStore.getState();

    setOpenSheet("tree-1", {
      memberId: "member-1",
      tab: "timeline",
      mode: "edit",
    });
    setOpenSheet("tree-2", {
      memberId: "member-2",
      tab: "media",
      mode: "view",
    });

    expect(useMemberSheetStore.getState().openSheets).toEqual({
      "tree-1": { memberId: "member-1", tab: "timeline", mode: "edit" },
      "tree-2": { memberId: "member-2", tab: "media", mode: "view" },
    });

    clearOpenSheet("tree-1");

    expect(useMemberSheetStore.getState().openSheets).toEqual({
      "tree-2": { memberId: "member-2", tab: "media", mode: "view" },
    });
  });
});
