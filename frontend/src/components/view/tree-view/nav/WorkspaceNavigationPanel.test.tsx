import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useSectionStore } from "@/hooks/useSectionStore";
import { useSavedViewStore } from "@/hooks/useSavedViewStore";
import { useWorkspaceNavStore } from "@/hooks/useWorkspaceNavStore";
import { SavedViewDB } from "@/types/savedView";
import { WorkspaceNavigationPanel } from "./WorkspaceNavigationPanel";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { useWorkspaceSharingStore } from "@/hooks/useWorkspaceSharingStore";
import { createMember, type Member } from "@/types/member";
import { SectionDB } from "@/types/section";

// jsdom doesn't implement matchMedia; useIsMobile needs it to mount.
beforeEach(() => {
  window.matchMedia ??= vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }) as unknown as typeof window.matchMedia;
});

const SECTION: SectionDB = {
  id: "section-1",
  workspace_id: "tree-1",
  name: "Smith branch",
  position: 0,
  created_at: "2026-01-01T00:00:00Z",
  member_count: 3,
  can_write: true,
};

const ANNA: Member = {
  ...createMember({ x: 0, y: 0 }),
  id: "new-focus",
  firstName: "Anna",
  lastName: "Hofer",
};

function makeView(overrides: Partial<SavedViewDB> = {}): SavedViewDB {
  return {
    id: "v1",
    workspace_id: "tree-1",
    owner_id: "u1",
    name: "My view",
    focus_member_id: "new-focus",
    section_ids: [],
    ancestor_depth: 3,
    descendant_depth: 3,
    include_partners: true,
    filters: {},
    config_version: 1,
    version: 1,
    created_at: "2024-01-01T00:00:00Z",
    updated_at: "2024-01-01T00:00:00Z",
    last_opened: null,
    positions: [],
    ...overrides,
  };
}

describe("WorkspaceNavigationPanel — saved view create/edit focus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useWorkspaceStore.setState({
      selectedTree: { id: "tree-1", name: "Our family", role: "owner" },
    });
    useWorkspaceSharingStore.setState({
      workspaceId: "tree-1",
      access: [],
      candidates: [],
      sections: [SECTION],
      invitations: [],
      load: vi.fn().mockResolvedValue(undefined),
    });
    useSectionStore.setState({ sections: [], initialized: true });
    useSavedViewStore.setState({ views: [], initialized: true });
    useWorkspaceNavStore.getState().clear();
    useMemberStore.setState({
      members: [],
      focusRootId: null,
      branchRootId: null,
      focusSectionIds: null,
      setFocusRoot: vi.fn().mockResolvedValue(undefined),
      applySavedView: vi.fn().mockResolvedValue(undefined),
      focusSection: vi.fn().mockResolvedValue(undefined),
      exitFocus: vi.fn().mockResolvedValue(undefined),
    });
  });

  it("opens section sharing from the options menu and closes navigation", async () => {
    useSectionStore.setState({ sections: [SECTION] });
    render(<WorkspaceNavigationPanel workspaceId="tree-1" canWrite />);
    const trigger = screen.getByRole("button", { name: /saved views/i });
    fireEvent.click(trigger);
    fireEvent.keyDown(
      await screen.findByRole("button", { name: "Actions for Smith branch" }),
      { key: "Enter" },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Share section" }),
    );
    expect(
      await screen.findByRole("dialog", { name: 'Share "Smith branch"' }),
    ).toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(useWorkspaceNavStore.getState().selectedSectionId).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: 'Share "Smith branch"' }),
      ).not.toBeInTheDocument(),
    );
    fireEvent.click(trigger);
    expect(
      await screen.findByRole("button", { name: "Actions for Smith branch" }),
    ).toBeInTheDocument();
  });

  it("does not offer section sharing to editors", async () => {
    useWorkspaceStore.setState({
      selectedTree: { id: "tree-1", name: "Our family", role: "editor" },
    });
    useSectionStore.setState({ sections: [SECTION] });
    render(<WorkspaceNavigationPanel workspaceId="tree-1" canWrite />);
    fireEvent.click(screen.getByRole("button", { name: /saved views/i }));
    fireEvent.keyDown(
      await screen.findByRole("button", { name: "Actions for Smith branch" }),
      { key: "Enter" },
    );
    expect(
      await screen.findByRole("menuitem", { name: "Rename" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Share section" }),
    ).not.toBeInTheDocument();
  });

  it("focuses a newly created view's focus member even though the store's list hasn't caught up yet", async () => {
    // The mocked action resolves with the new view but — deliberately, to
    // reproduce the stale-closure bug — never adds it to `views`, standing
    // in for the render that hasn't happened yet when onSaved fires.
    const created = makeView({ id: "v2", focus_member_id: "new-focus" });
    useSavedViewStore.setState({
      createSavedView: vi.fn().mockResolvedValue(created),
    });

    useMemberStore.setState({ members: [ANNA], branchRootId: ANNA.id });
    render(<WorkspaceNavigationPanel workspaceId="tree-1" canWrite />);

    fireEvent.click(screen.getByRole("button", { name: "Save this view" }));
    fireEvent.change(await screen.findByLabelText("Name"), {
      target: { value: "New view" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(useMemberStore.getState().applySavedView).toHaveBeenCalledWith(
        created,
      ),
    );
    expect(useWorkspaceNavStore.getState().selectedSavedViewId).toBe("v2");
  });

  it("names the branch on the canvas and leads back to the whole family", () => {
    useMemberStore.setState({ members: [ANNA], branchRootId: ANNA.id });
    render(<WorkspaceNavigationPanel workspaceId="tree-1" canWrite={false} />);

    expect(
      screen.getByRole("button", { name: /Showing: Branch of Anna Hofer/ }),
    ).toBeInTheDocument();
    // Only people who can edit can save views.
    expect(
      screen.queryByRole("button", { name: "Save this view" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show whole family" }));
    expect(useMemberStore.getState().exitFocus).toHaveBeenCalled();
  });

  it("offers no way back while the whole family is shown", () => {
    render(<WorkspaceNavigationPanel workspaceId="tree-1" canWrite />);
    expect(
      screen.queryByRole("button", { name: "Show whole family" }),
    ).not.toBeInTheDocument();
  });

  async function deleteSectionFromMenu(name: string) {
    fireEvent.click(screen.getByRole("button", { name: /saved views/i }));
    fireEvent.keyDown(
      await screen.findByRole("button", { name: `Actions for ${name}` }),
      { key: "Enter" },
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
  }

  it("switches to the whole family after deleting the open section", async () => {
    const deleteSection = vi.fn().mockResolvedValue(undefined);
    useSectionStore.setState({
      sections: [SECTION],
      getSectionDependents: vi.fn().mockResolvedValue({
        section_id: SECTION.id,
        member_count: 3,
        content_scope_counts: {},
        grant_count: 0,
        invitation_count: 0,
        public_link_count: 0,
      }),
      deleteSection,
    });
    useWorkspaceNavStore.getState().selectSection(SECTION.id);
    useMemberStore.setState({ focusSectionIds: [SECTION.id] });
    render(<WorkspaceNavigationPanel workspaceId="tree-1" canWrite />);

    await deleteSectionFromMenu("Smith branch");

    await waitFor(() =>
      expect(useWorkspaceNavStore.getState().mode).toBe("explore"),
    );
    expect(deleteSection).toHaveBeenCalledWith(SECTION.id);
    expect(useWorkspaceNavStore.getState().selectedSectionId).toBeNull();
    expect(useMemberStore.getState().exitFocus).toHaveBeenCalled();
  });

  it("keeps the open section when a different section is deleted", async () => {
    const other: SectionDB = { ...SECTION, id: "section-2", name: "Other" };
    const deleteSection = vi.fn().mockResolvedValue(undefined);
    useSectionStore.setState({
      sections: [SECTION, other],
      getSectionDependents: vi.fn().mockResolvedValue({
        section_id: other.id,
        member_count: 1,
        content_scope_counts: {},
        grant_count: 0,
        invitation_count: 0,
        public_link_count: 0,
      }),
      deleteSection,
    });
    useWorkspaceNavStore.getState().selectSection(SECTION.id);
    render(<WorkspaceNavigationPanel workspaceId="tree-1" canWrite />);

    await deleteSectionFromMenu("Other");

    await waitFor(() => expect(deleteSection).toHaveBeenCalledWith(other.id));
    expect(useWorkspaceNavStore.getState().selectedSectionId).toBe(SECTION.id);
    expect(useMemberStore.getState().exitFocus).not.toHaveBeenCalled();
  });
});
