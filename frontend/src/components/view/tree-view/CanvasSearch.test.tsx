import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMemberStore } from "@/hooks/useMemberStore";
import { createMember, type Member } from "@/types/member";
import { CanvasSearch } from "./CanvasSearch";

const person = (id: string, values: Partial<Member>): Member => ({
  ...createMember({ x: 0, y: 0 }),
  id,
  ...values,
});

const type = (query: string) =>
  fireEvent.change(screen.getByPlaceholderText("Search people…"), {
    target: { value: query },
  });

describe("CanvasSearch", () => {
  const searchOtherTrees = vi.fn().mockResolvedValue([]);

  beforeEach(() => {
    vi.clearAllMocks();
    useMemberStore.setState({
      windowed: false,
      searchOtherTrees,
      members: [
        person("homer", { firstName: "Homer 2", lastName: "Simpson" }),
        person("anna", {
          firstName: "Anna",
          lastName: "Müller",
          maidenName: "Huber",
          gender: "f",
          date: { birth: "1903-02-01", death: "1988" },
        }),
      ],
    });
  });

  it("picks the person with Enter", () => {
    const onSelect = vi.fn();
    render(<CanvasSearch workspaceId="tree-1" onSelect={onSelect} />);
    type("huber");
    expect(screen.getByText("née Huber · 1903")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByPlaceholderText("Search people…"), {
      key: "Enter",
    });
    expect(onSelect).toHaveBeenCalledWith("anna");
  });

  it.each([
    ["Simpson Homer", "Homer 2 Simpson"],
    ["Müller 1903", "Anna Müller"],
    ["Müller 1988", "Anna Müller"],
  ])("matches %s like the server-backed search", (query, name) => {
    render(<CanvasSearch workspaceId="tree-1" onSelect={vi.fn()} />);
    type(query);
    expect(screen.getByText(name)).toBeInTheDocument();
  });

  it("stays within the public workspace", async () => {
    vi.useFakeTimers();
    render(<CanvasSearch workspaceId="tree-1" onSelect={vi.fn()} />);
    type("nobody");
    await vi.advanceTimersByTimeAsync(1000);
    expect(searchOtherTrees).not.toHaveBeenCalled();
    expect(screen.getByText("No one found")).toBeInTheDocument();
    vi.useRealTimers();
  });
});
