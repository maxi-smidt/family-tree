import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEventStore } from "@/hooks/useEventStore";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useStoryStore } from "@/hooks/useStoryStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { createMember, type Member } from "@/types/member";
import type { Event } from "@/types/event";
import type { Story } from "@/types/story";
import { TimelineView } from "./TimelineView";

// Closed editors are unrelated to chronology. Keep the real view, stores,
// cards, date formatting and list rendering so a sorting regression is visible.
vi.mock("./EventDialog", () => ({ EventDialog: () => null }));
vi.mock("@/components/shared/member-sheet/StoryDialog", () => ({
  StoryDialog: () => null,
}));

function event(id: string, date: string): Event {
  return {
    id,
    eventType: "marriage",
    linkedMemberIds: [],
    date,
    location: id,
    description: null,
    createdAt: "2026-01-01T00:00:00Z",
    documentIds: [],
  };
}

function story(title: string, date: string | null): Story {
  return {
    id: title,
    title,
    date,
    content: "",
    linkedMemberIds: [],
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    documentIds: [],
  };
}

describe("TimelineView chronology", () => {
  beforeEach(() => {
    useWorkspaceStore.setState({ isReady: true, selectedTree: undefined });
    useMemberStore.setState({ members: [] });
    useEventStore.setState({ events: [], initialized: true });
    useStoryStore.setState({ stories: [], initialized: true });
  });

  it("renders events, stories and member vitals newest-first across partial dates, with undated content last", () => {
    useMemberStore.setState({
      members: [
        {
          ...createMember({ x: 0, y: 0 }),
          id: "member",
          firstName: "Vital",
          lastName: "Person",
          date: { birth: "2000-01-15", death: null },
        },
      ],
    });
    useEventStore.setState({
      events: [
        event("Year event", "2000"),
        event("Newest event", "2024-01-01"),
      ],
    });
    useStoryStore.setState({
      stories: [story("Undated story", null), story("Month story", "2000-01")],
    });

    render(<TimelineView />);

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(5);
    [
      "Newest event",
      "Vital Person",
      "Month story",
      "Year event",
      "Undated story",
    ].forEach((label, index) => expect(items[index]).toHaveTextContent(label));
  });
});

describe("TimelineView edit controls", () => {
  const setTree = (read_only: string[]) =>
    useWorkspaceStore.setState({
      isReady: true,
      selectedTree: { id: "tree-1", name: "Tree", role: "editor", read_only },
    });

  beforeEach(() => {
    useMemberStore.setState({ members: [] });
    useEventStore.setState({
      events: [event("Wedding", "2000")],
      initialized: true,
    });
    useStoryStore.setState({
      stories: [story("Memoir", "2001")],
      initialized: true,
    });
  });

  it("follows Stories for stories and Events for events", () => {
    setTree(["stories"]);
    const { rerender } = render(<TimelineView />);
    expect(screen.queryByLabelText("Edit story")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Delete story")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Edit event")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add event" })).toBeVisible();

    act(() => setTree(["events"]));
    rerender(<TimelineView />);
    expect(screen.getByLabelText("Edit story")).toBeInTheDocument();
    expect(screen.queryByLabelText("Edit event")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add event" }),
    ).not.toBeInTheDocument();
  });
});

describe("TimelineView people", () => {
  const person = (
    id: string,
    firstName: string,
    death: string | null,
  ): Member => ({
    ...createMember({ x: 0, y: 0 }),
    id,
    firstName,
    lastName: "Hofer",
    date: { birth: "", death },
  });
  const openPerson = () =>
    useMemberSheetStore.getState().openSheets["tree-1"]?.memberId;

  beforeEach(() => {
    useWorkspaceStore.setState({
      isReady: true,
      selectedTree: { id: "tree-1", name: "Tree", role: "owner" },
    });
    useMemberSheetStore.setState({ openSheets: {} });
    useMemberStore.setState({
      members: [person("hans", "Hans", "1961"), person("maria", "Maria", null)],
    });
    useEventStore.setState({
      events: [
        {
          ...event("Wien", "1930"),
          linkedMemberIds: ["hans", "maria"],
          description: "In the old church.",
        },
      ],
      initialized: true,
    });
    useStoryStore.setState({ stories: [], initialized: true });
  });

  it("opens the person of a birth or death", () => {
    render(<TimelineView />);
    fireEvent.click(screen.getByRole("button", { name: "Hans Hofer died" }));
    expect(openPerson()).toBe("hans");
  });

  it("opens each person of an event, and still expands its details", () => {
    render(<TimelineView />);
    fireEvent.click(screen.getByRole("button", { name: "Maria" }));
    expect(openPerson()).toBe("maria");

    const toggle = screen.getByRole("button", { name: /^Hans & Maria · / });
    const expanded = toggle.getAttribute("aria-expanded");
    fireEvent.click(toggle);
    expect(toggle).not.toHaveAttribute("aria-expanded", expanded);
  });
});
