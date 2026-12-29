import { beforeEach, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import { WorkspaceService } from "@/services/WorkspaceService";
import { useMemberStore } from "./useMemberStore";
import { useRelationCreation } from "./useRelationCreation";
import { useWorkspaceStore } from "./useWorkspaceStore";
import { createMember } from "@/types/member";

vi.mock("@/services/WorkspaceService");
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const anna = {
  ...createMember({ x: 0, y: 0 }),
  id: "anna",
  relations: [
    { fromMemberId: "anna", toMemberId: "ben", relationType: "married" },
  ],
};
const ben = { ...createMember({ x: 0, y: 0 }), id: "ben" };

beforeEach(() => {
  vi.clearAllMocks();
  useWorkspaceStore.setState({
    selectedTree: { id: "tree-1", name: "Tree", role: "owner" },
  });
  useMemberStore.setState({
    members: [anna, ben],
    undoStack: [],
    refreshMembers: vi.fn().mockResolvedValue(undefined),
  });
  vi.mocked(WorkspaceService.addRelation).mockResolvedValue(undefined);
  vi.mocked(WorkspaceService.removeRelation).mockResolvedValue(undefined);
});

async function pick(relationType: string) {
  const { result } = renderHook(() => useRelationCreation());
  act(() =>
    result.current.setNewRelation({
      source: "ben",
      target: "anna",
      sourceHandle: null,
      targetHandle: null,
    }),
  );
  await act(async () => result.current.confirmRelation(relationType));
}

it("replaces the relation as one undo step", async () => {
  await pick("divorced");

  expect(WorkspaceService.addRelation).toHaveBeenCalledWith(
    "tree-1",
    "ben",
    "anna",
    "divorced",
  );
  expect(WorkspaceService.removeRelation).toHaveBeenCalledWith(
    "tree-1",
    "anna",
    "ben",
    "married",
  );
  expect(useMemberStore.getState().undoStack).toHaveLength(1);
});

it("keeps the old relation and says so when the new one fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(WorkspaceService.addRelation).mockRejectedValueOnce(
    new Error("offline"),
  );

  await pick("divorced");

  expect(WorkspaceService.removeRelation).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledOnce();
});

it("leaves a relation alone when the same type is picked again", async () => {
  await pick("married");

  expect(WorkspaceService.addRelation).not.toHaveBeenCalled();
  expect(WorkspaceService.removeRelation).not.toHaveBeenCalled();
});
