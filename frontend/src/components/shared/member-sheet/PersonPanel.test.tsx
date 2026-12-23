import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveViewStore } from "@/hooks/useActiveViewStore";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { useEventStore } from "@/hooks/useEventStore";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useNavigationStore } from "@/hooks/useNavigationStore";
import { useStoryStore } from "@/hooks/useStoryStore";
import { useTaskStore } from "@/hooks/useTaskStore";
import { useTabPreferences } from "@/hooks/useTabPreferences";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { createMember, type Member } from "@/types/member";
import { openMember } from "@/utils/openMember";
import PersonPanel from "./PersonPanel";

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
// The content of the panel is covered by its own tests.
vi.mock("./PersonProfile", () => ({
  PersonProfile: ({
    member,
    onOpenMember,
  }: {
    member: Member;
    onOpenMember: (id: string) => void;
  }) => (
    <button type="button" onClick={() => onOpenMember("eva")}>
      {member.firstName}
    </button>
  ),
}));

const person = (id: string, firstName: string): Member => ({
  ...createMember({ x: 0, y: 0 }),
  id,
  firstName,
});

const openMenu = async () => {
  fireEvent.pointerDown(
    await screen.findByRole("button", { name: "More actions" }),
    { button: 0, ctrlKey: false },
  );
  await screen.findByRole("menu");
};

const openPerson = () =>
  useMemberSheetStore.getState().openSheets["tree-1"]?.memberId;

describe("PersonPanel", () => {
  const setFocusRoot = vi.fn();

  beforeEach(() => {
    vi.mocked(toast.error).mockReset();
    setFocusRoot.mockReset();
    useWorkspaceStore.setState({
      isReady: true,
      selectedTree: { id: "tree-1", name: "Family", role: "owner" },
    });
    useMemberStore.setState({
      members: [person("karl", "Karl"), person("eva", "Eva")],
      detailLoadedIds: new Set(["karl", "eva"]),
      fetchMemberDetail: vi.fn().mockResolvedValue(undefined),
      windowed: false,
      focusPending: false,
      pendingLocateMemberId: null,
      setFocusRoot,
    });
    useActiveViewStore.setState({ activeView: "timeline-view" });
    useNavigationStore.setState({ pendingView: null });
    useTabPreferences.setState({ order: [], hidden: [], loaded: true });
    useMemberSheetStore.setState({ openSheets: {} });
    // What the panel would otherwise load on opening.
    useEventStore.setState({ initialized: true });
    useStoryStore.setState({ initialized: true });
    useTaskStore.setState({ initialized: true });
    useDocumentStore.setState({ initialized: true });
    useGalleryStore.setState({ initialized: true });
  });

  it("walks to a relative without leaving the page", async () => {
    openMember("karl");
    render(<PersonPanel />);

    fireEvent.click(await screen.findByRole("button", { name: "Karl" }));

    expect(await screen.findByRole("button", { name: "Eva" })).toBeVisible();
    expect(openPerson()).toBe("eva");
    expect(useNavigationStore.getState().pendingView).toBeNull();
    expect(useMemberStore.getState().pendingLocateMemberId).toBeNull();
  });

  it("centres a relative on the tree when that is the page", async () => {
    useActiveViewStore.setState({ activeView: "tree-view" });
    openMember("karl");
    render(<PersonPanel />);

    await openMenu();
    expect(screen.queryByRole("menuitem", { name: "Show in tree" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.click(await screen.findByRole("button", { name: "Karl" }));

    expect(useMemberStore.getState().pendingLocateMemberId).toBe("eva");
  });

  it("offers the way to the person's place in the tree", async () => {
    openMember("karl");
    render(<PersonPanel />);

    await openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Show in tree" }));

    await waitFor(() =>
      expect(useNavigationStore.getState().pendingView).toBe("tree-view"),
    );
    expect(useMemberStore.getState().pendingLocateMemberId).toBe("karl");
  });

  it("loads someone outside the loaded part of a large tree", async () => {
    useMemberStore.setState({ windowed: true });
    openMember("anna");
    render(<PersonPanel />);

    expect(setFocusRoot).toHaveBeenCalledExactlyOnceWith("anna");
    act(() => useMemberStore.setState({ members: [person("anna", "Anna")] }));

    expect(await screen.findByRole("button", { name: "Anna" })).toBeVisible();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("closes with a message when the person can't be reached", () => {
    openMember("nobody");
    render(<PersonPanel />);

    expect(toast.error).toHaveBeenCalledWith(
      "That person isn't available to you.",
    );
    expect(openPerson()).toBeUndefined();
  });
});
