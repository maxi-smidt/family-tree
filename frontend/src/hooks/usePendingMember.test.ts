import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePendingMember } from "./usePendingMember";
import { useMemberStore } from "./useMemberStore";
import { useSectionStore } from "./useSectionStore";
import { createMember, Member } from "@/types/member";
import { SectionSuggestionDB } from "@/types/section";

const PARENT: Member = {
  ...createMember({ x: 0, y: 0 }),
  id: "parent-1",
  firstName: "Otto",
  lastName: "Adams",
};

const SUGGESTION: SectionSuggestionDB = {
  section: {
    id: "s1",
    workspace_id: "tree-1",
    name: "Vienna branch",
    position: 0,
    created_at: "2024-01-01T00:00:00Z",
    member_count: 4,
    can_write: true,
  },
  matched_via_member_ids: ["parent-1"],
};

describe("usePendingMember — new-member section suggestions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useMemberStore.setState({
      members: [PARENT],
      focusSectionIds: null,
      addMember: vi.fn().mockResolvedValue(undefined),
      addRelation: vi.fn().mockResolvedValue(undefined),
    });
    useSectionStore.setState({
      getSectionSuggestions: vi.fn().mockResolvedValue([]),
      addMemberToSections: vi.fn().mockResolvedValue(undefined),
    });
  });

  it("surfaces suggestions after a relation-creating save", async () => {
    vi.mocked(
      useSectionStore.getState().getSectionSuggestions,
    ).mockResolvedValue([SUGGESTION]);
    const { result } = renderHook(() =>
      usePendingMember({ onHorizontalRelationReady: vi.fn() }),
    );

    act(() => result.current.onAddChild("parent-1"));
    await act(async () => {
      await result.current.saveNewMember({
        firstName: "Lea",
        lastName: "Adams",
      });
    });

    expect(useSectionStore.getState().getSectionSuggestions).toHaveBeenCalled();
    expect(result.current.sectionSuggestions).toEqual({
      memberId: expect.any(String),
      memberName: "Lea Adams",
      suggestions: [SUGGESTION],
    });
  });

  it("does not check suggestions when the save has no relation", async () => {
    const { result } = renderHook(() =>
      usePendingMember({ onHorizontalRelationReady: vi.fn() }),
    );

    act(() => result.current.createNew(createMember({ x: 0, y: 0 })));
    await act(async () => {
      await result.current.saveNewMember({
        firstName: "Lea",
        lastName: "Adams",
      });
    });

    expect(
      useSectionStore.getState().getSectionSuggestions,
    ).not.toHaveBeenCalled();
    expect(result.current.sectionSuggestions).toBeNull();
  });

  it("adding to a suggested section adds the member to it", async () => {
    vi.mocked(
      useSectionStore.getState().getSectionSuggestions,
    ).mockResolvedValue([SUGGESTION]);
    const { result } = renderHook(() =>
      usePendingMember({ onHorizontalRelationReady: vi.fn() }),
    );

    act(() => result.current.onAddChild("parent-1"));
    await act(async () => {
      await result.current.saveNewMember({
        firstName: "Lea",
        lastName: "Adams",
      });
    });
    const memberId = result.current.sectionSuggestions?.memberId as string;

    await act(async () => {
      await result.current.addToSuggestedSection("s1");
    });

    expect(useSectionStore.getState().addMemberToSections).toHaveBeenCalledWith(
      memberId,
      ["s1"],
    );
  });

  it("does not suggest sections while working in a section", async () => {
    useMemberStore.setState({ focusSectionIds: ["s1"] });
    vi.mocked(
      useSectionStore.getState().getSectionSuggestions,
    ).mockResolvedValue([SUGGESTION]);
    const { result } = renderHook(() =>
      usePendingMember({ onHorizontalRelationReady: vi.fn() }),
    );

    act(() => result.current.onAddChild("parent-1"));
    await act(async () => {
      await result.current.saveNewMember({
        firstName: "Lea",
        lastName: "Adams",
      });
    });

    expect(
      useSectionStore.getState().getSectionSuggestions,
    ).not.toHaveBeenCalled();
    expect(result.current.sectionSuggestions).toBeNull();
  });

  it("checkSectionSuggestions surfaces suggestions for an already-saved member (horizontal/partner flow)", async () => {
    useMemberStore.setState({
      members: [
        PARENT,
        {
          ...createMember({ x: 0, y: 0 }),
          id: "new-partner",
          firstName: "Lea",
          lastName: "Adams",
        },
      ],
    });
    vi.mocked(
      useSectionStore.getState().getSectionSuggestions,
    ).mockResolvedValue([SUGGESTION]);
    const { result } = renderHook(() =>
      usePendingMember({ onHorizontalRelationReady: vi.fn() }),
    );

    await act(async () => {
      await result.current.checkSectionSuggestions("new-partner");
    });

    expect(
      useSectionStore.getState().getSectionSuggestions,
    ).toHaveBeenCalledWith("new-partner");
    expect(result.current.sectionSuggestions).toEqual({
      memberId: "new-partner",
      memberName: "Lea Adams",
      suggestions: [SUGGESTION],
    });
  });

  it("skipping clears the suggestion without adding anything", async () => {
    vi.mocked(
      useSectionStore.getState().getSectionSuggestions,
    ).mockResolvedValue([SUGGESTION]);
    const { result } = renderHook(() =>
      usePendingMember({ onHorizontalRelationReady: vi.fn() }),
    );

    act(() => result.current.onAddChild("parent-1"));
    await act(async () => {
      await result.current.saveNewMember({
        firstName: "Lea",
        lastName: "Adams",
      });
    });

    act(() => result.current.dismissSectionSuggestions());

    expect(result.current.sectionSuggestions).toBeNull();
    expect(
      useSectionStore.getState().addMemberToSections,
    ).not.toHaveBeenCalled();
  });
});

describe("usePendingMember — placing new relatives", () => {
  it("puts a second parent beside the first, not on top of them", () => {
    const first: Member = {
      ...createMember({ x: 0, y: -200 }),
      id: "first-parent",
    };
    useMemberStore.setState({ members: [PARENT, first] });
    const { result } = renderHook(() =>
      usePendingMember({ onHorizontalRelationReady: vi.fn() }),
    );

    act(() => result.current.onAddParent("parent-1"));

    expect(result.current.pendingNewMember?.position).toEqual({
      x: 300,
      y: -200,
    });
  });

  it("moves a person added from the toolbar off an occupied spot", () => {
    useMemberStore.setState({ members: [PARENT] });
    const { result } = renderHook(() =>
      usePendingMember({ onHorizontalRelationReady: vi.fn() }),
    );

    act(() => result.current.createNew(createMember({ x: 0, y: 0 })));

    expect(result.current.pendingNewMember?.position).toEqual({ x: 300, y: 0 });
  });
});
