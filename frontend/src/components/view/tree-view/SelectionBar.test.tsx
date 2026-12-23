import { fireEvent, render, screen } from "@testing-library/react";
import type { Node } from "@xyflow/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useWorkspaceNavStore } from "@/hooks/useWorkspaceNavStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { createMember, type Member } from "@/types/member";
import { SelectionBar } from "./SelectionBar";

const person = (id: string, values: Partial<Member> = {}): Member => ({
  ...createMember({ x: 0, y: 0 }),
  id,
  firstName: id,
  lastName: "Hofer",
  ...values,
});

const nodes = (...ids: string[]) =>
  ids.map((id) => ({ id, position: { x: 0, y: 0 }, data: {} })) as Node[];

const show = (selectedNodes: Node[], onRemove = vi.fn()) => {
  render(
    <SelectionBar
      selectedNodes={selectedNodes}
      onRemove={onRemove}
      onClear={vi.fn()}
    />,
  );
  return onRemove;
};
const button = (name: string) => screen.queryByRole("button", { name });

describe("SelectionBar", () => {
  const setFocusRoot = vi.fn().mockResolvedValue(undefined);
  const batchSetCollapsed = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    useWorkspaceStore.setState({
      selectedTree: { id: "tree-1", name: "Hofer", role: "owner" },
    });
    useMemberStore.setState({
      branchRootId: null,
      setFocusRoot,
      batchSetCollapsed,
      members: [
        person("Anna"),
        person("Franz", {
          parents: { maternalParent: "Anna", paternalParent: null },
        }),
        person("Karl", { isCollapsed: true }),
      ],
    });
  });

  it("is empty while nobody is selected", () => {
    show([]);
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
  });

  it("shows only the selected person's branch, leaving an open section", () => {
    useWorkspaceNavStore.getState().selectSection("section-1");
    show(nodes("Anna"));
    expect(screen.getByText("Anna Hofer")).toBeInTheDocument();
    fireEvent.click(button("Show only this branch")!);
    expect(setFocusRoot).toHaveBeenCalledWith("Anna");
    expect(useWorkspaceNavStore.getState().mode).toBe("explore");
  });

  it("offers collapse and expand only where they do something", () => {
    show(nodes("Franz"));
    expect(button("Collapse children")).not.toBeInTheDocument();
    expect(button("Expand children")).not.toBeInTheDocument();
  });

  it("collapses the people with children and expands the collapsed ones", () => {
    show(nodes("Anna", "Franz", "Karl"));
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    expect(button("Show only this branch")).not.toBeInTheDocument();
    fireEvent.click(button("Collapse children")!);
    expect(batchSetCollapsed).toHaveBeenLastCalledWith([
      { id: "Anna", isCollapsed: true },
    ]);
    fireEvent.click(button("Expand children")!);
    expect(batchSetCollapsed).toHaveBeenLastCalledWith([
      { id: "Karl", isCollapsed: false },
    ]);
  });

  it("hands the selected people to the remove dialog", () => {
    const onRemove = show(nodes("Franz"));
    fireEvent.click(button("Remove")!);
    expect(onRemove).toHaveBeenCalledWith([
      expect.objectContaining({ id: "Franz" }),
    ]);
  });
});
