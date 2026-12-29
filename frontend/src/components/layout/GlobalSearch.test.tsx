import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { useSectionStore } from "@/hooks/useSectionStore";
import { useSavedViewStore } from "@/hooks/useSavedViewStore";
import { useWorkspaceNavStore } from "@/hooks/useWorkspaceNavStore";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useEventStore } from "@/hooks/useEventStore";
import { createMember, type Member } from "@/types/member";
import { useNavigationStore } from "@/hooks/useNavigationStore";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { useActiveViewStore } from "@/hooks/useActiveViewStore";
import type { DocumentSearchResult } from "@/types/document";
import type { Workspace } from "@/types/workspace";
import type { SectionDB } from "@/types/section";
import type { SavedViewDB } from "@/types/savedView";
import { GlobalSearch } from "./GlobalSearch";
import { NEW_PERSON_EVENT } from "@/lib/keyboardShortcuts";

const OPEN: Workspace = { id: "ws-1", name: "Smidt family", role: "owner" };
const OTHER: Workspace = { id: "ws-2", name: "Smith cousins", role: "viewer" };

const SECTION: SectionDB = {
  id: "sec-1",
  workspace_id: "ws-1",
  name: "Smidt line",
  position: 0,
  created_at: "2026-01-01T00:00:00Z",
  member_count: 4,
  can_write: true,
};

const VIEW: SavedViewDB = {
  id: "view-1",
  workspace_id: "ws-1",
  owner_id: "me",
  name: "Smidt grandparents",
  focus_member_id: null,
  section_ids: [],
  ancestor_depth: 2,
  descendant_depth: 2,
  include_partners: true,
  filters: {},
  config_version: 1,
  version: 1,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  last_opened: null,
  positions: [],
};

const DOCUMENT_RESULT: DocumentSearchResult = {
  hits: [
    {
      documentId: "doc-1",
      documentTitle: "Taufbuch Graz",
      documentDate: null,
      field: "text",
      fileId: "file-1",
      fileName: "scan.png",
      page: 3,
      snippet: "Pate war Johann Weber aus Graz",
      highlights: [[16, 21]],
      matchCount: 2,
      matchedWords: ["weber"],
    },
  ],
  total: 1,
  truncated: false,
  fuzzy: false,
};

const MARIA: Member = {
  ...createMember({ x: 0, y: 0 }),
  id: "maria",
  firstName: "Maria",
  lastName: "Hofer",
  maidenName: "Brandl",
  gender: "f",
  date: { birth: "1925", death: "2010" },
};

/** A person as the server's searches return them. */
const row = (id: string, firstName: string) => ({
  id,
  firstName,
  lastName: "Hofer",
  maidenName: null,
  gender: null,
  imageData: null,
  deceased: false,
  dateOfBirth: null,
  dateOfDeath: null,
});

const openPalette = (query: string) => {
  render(<GlobalSearch />);
  fireEvent.click(screen.getByRole("button"));
  fireEvent.change(screen.getByRole("combobox"), {
    target: { value: query },
  });
};

describe("GlobalSearch", () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      workspaces: [OPEN, OTHER],
      selectedTree: OPEN,
      selectTree: vi.fn().mockResolvedValue(undefined),
    });
    useSectionStore.setState({ sections: [SECTION], initialized: true });
    useSavedViewStore.setState({
      views: [VIEW],
      initialized: true,
      openSavedView: vi.fn().mockResolvedValue(undefined),
    });
    useActiveViewStore.setState({ activeView: "tree-view" });
    useMemberSheetStore.setState({ openSheets: {} });
    useMemberStore.setState({
      members: [],
      windowed: false,
      pendingLocateMemberId: null,
      searchMembers: vi.fn().mockResolvedValue([]),
      searchOtherTrees: vi.fn().mockResolvedValue([]),
      focusSection: vi.fn().mockResolvedValue(undefined),
    });
    useEventStore.setState({ events: [], initialized: true });
    useWorkspaceNavStore.getState().clear();
    useNavigationStore.setState({ pendingView: null });
    useDocumentStore.setState({
      focus: null,
      searchDocuments: vi.fn().mockResolvedValue(null),
    });
  });

  it("finds events no other view has loaded yet", async () => {
    const refreshEvents = vi.fn().mockImplementation(async () =>
      useEventStore.setState({
        initialized: true,
        events: [
          {
            id: "e1",
            eventType: "marriage",
            date: "1950",
            location: "Graz",
            description: null,
            memberIds: [],
          } as never,
        ],
      }),
    );
    useEventStore.setState({ initialized: false, refreshEvents });
    render(<GlobalSearch />);
    expect(refreshEvents).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button"));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "graz" },
    });

    expect(await screen.findByText(/marriage/i)).toBeInTheDocument();
    expect(refreshEvents).toHaveBeenCalledWith("ws-1");
  });

  it("searches document texts and opens the matching file", async () => {
    const searchDocuments = vi.fn().mockResolvedValue(DOCUMENT_RESULT);
    useDocumentStore.setState({ searchDocuments });
    openPalette("weber");
    expect(await screen.findByText("Taufbuch Graz")).toBeInTheDocument();
    expect(searchDocuments).toHaveBeenCalledWith("weber", 6);
    expect(screen.getByText("Weber").tagName).toBe("MARK");
    expect(screen.getByText("scan.png · p. 3")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Taufbuch Graz"));
    expect(useDocumentStore.getState().focus).toEqual({
      documentId: "doc-1",
      fileId: "file-1",
      words: ["weber"],
    });
    expect(useActiveViewStore.getState().mediaSection).toBe("documents");
    expect(useActiveViewStore.getState().activeView).toBe("media-view");
  });

  it("lists matching sections, saved views and other workspaces", () => {
    openPalette("smi");
    expect(screen.getByText("Smidt line")).toBeInTheDocument();
    expect(screen.getByText("Smidt grandparents")).toBeInTheDocument();
    expect(screen.getByText("Smith cousins")).toBeInTheDocument();
    // The workspace already open is not offered as a switch target.
    expect(screen.queryByText("Smidt family")).not.toBeInTheDocument();
  });

  it("opens a section on the tree", () => {
    openPalette("line");
    fireEvent.click(screen.getByText("Smidt line"));
    expect(useWorkspaceNavStore.getState().selectedSectionId).toBe("sec-1");
    expect(useMemberStore.getState().focusSection).toHaveBeenCalledWith(
      "sec-1",
    );
    expect(useNavigationStore.getState().pendingView).toBe("tree-view");
  });

  it("opens a saved view on the tree", () => {
    openPalette("grand");
    fireEvent.click(screen.getByText("Smidt grandparents"));
    expect(useWorkspaceNavStore.getState().selectedSavedViewId).toBe("view-1");
    expect(useSavedViewStore.getState().openSavedView).toHaveBeenCalledWith(
      "view-1",
    );
    expect(useNavigationStore.getState().pendingView).toBe("tree-view");
  });

  it("switches to another workspace", () => {
    openPalette("cousins");
    fireEvent.click(screen.getByText("Smith cousins"));
    expect(useWorkspaceStore.getState().selectTree).toHaveBeenCalledWith(OTHER);
  });

  it("offers a global new-person action as a fallback for browser-reserved Cmd+N", () => {
    useWorkspaceStore.setState({ isReady: true });
    const openPerson = vi.fn();
    window.addEventListener(NEW_PERSON_EVENT, openPerson);
    openPalette("new person");
    fireEvent.click(screen.getByRole("option", { name: "New person" }));
    expect(openPerson).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    window.removeEventListener(NEW_PERSON_EVENT, openPerson);
  });

  it("hides person creation for a viewer", () => {
    useWorkspaceStore.setState({
      isReady: true,
      selectedTree: { ...OPEN, role: "viewer" },
    });
    openPalette("new person");
    expect(
      screen.queryByRole("option", { name: "New person" }),
    ).not.toBeInTheDocument();
  });

  it("centres a person on the tree without covering it", () => {
    useMemberStore.setState({ members: [MARIA] });
    openPalette("brandl");
    expect(screen.getByText("1925–2010")).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Maria Hofer/));
    expect(useMemberStore.getState().pendingLocateMemberId).toBe("maria");
    expect(useMemberSheetStore.getState().openSheets["ws-1"]).toBeUndefined();
  });

  it("opens a person's panel on any other page", () => {
    useActiveViewStore.setState({ activeView: "list-view" });
    useMemberStore.setState({ members: [MARIA] });
    openPalette("maria");
    fireEvent.click(screen.getByText(/Maria Hofer/));
    expect(useMemberSheetStore.getState().openSheets["ws-1"]?.memberId).toBe(
      "maria",
    );
    expect(useMemberStore.getState().pendingLocateMemberId).toBeNull();
  });

  it("finds people of the open workspace who aren't loaded", async () => {
    const searchMembers = vi
      .fn()
      .mockResolvedValue([row("maria", "Maria"), row("mario", "Mario")]);
    useMemberStore.setState({
      members: [MARIA],
      windowed: true,
      searchMembers,
    });
    openPalette("mari");
    fireEvent.click(await screen.findByText("Mario Hofer"));
    expect(searchMembers).toHaveBeenCalledWith("ws-1", "mari", 8);
    expect(useMemberStore.getState().pendingLocateMemberId).toBe("mario");
  });

  it("finds people in other workspaces and opens them there", async () => {
    const openTreeAndLocateMember = vi.fn().mockResolvedValue(undefined);
    useWorkspaceStore.setState({ openTreeAndLocateMember });
    useMemberStore.setState({
      searchOtherTrees: vi.fn().mockResolvedValue([
        {
          ...row("lena", "Lena"),
          workspaceId: "ws-2",
          workspaceName: "Smith cousins",
        },
      ]),
    });
    openPalette("lena");
    expect(
      await screen.findByText("People in Smith cousins"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("Lena Hofer"));
    expect(openTreeAndLocateMember).toHaveBeenCalledWith("ws-2", "lena");
  });
});
