import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { useEventStore } from "@/hooks/useEventStore";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useIdentityLinkStore } from "@/hooks/useIdentityLinkStore";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useStoryStore } from "@/hooks/useStoryStore";
import { useTaskStore } from "@/hooks/useTaskStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { createMember, type Member } from "@/types/member";
import type { Workspace } from "@/types/workspace";
import type { MemberSheetState } from "@/utils/memberSheetState";
import { MemberSheet } from "./MemberSheet";

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

const ADA: Member = {
  ...createMember({ x: 0, y: 0 }),
  id: "ada",
  gender: "f",
  firstName: "Ada",
  lastName: "Lovelace",
  deceased: true,
  date: { birth: "1815-12-10", death: "1852-12-27" },
  parents: { paternalParent: "george", maternalParent: null },
};
const GEORGE: Member = {
  ...createMember({ x: 0, y: 0 }),
  id: "george",
  gender: "m",
  firstName: "George",
  lastName: "Byron",
  deceased: true,
  date: { birth: "1788-01-22", death: "1824-04-19" },
};

const EVENT = {
  id: "event-1",
  eventType: "marriage",
  date: "1835-07-08",
  location: "London",
  description: null,
  linkedMemberIds: ["ada"],
  documentIds: [],
  createdAt: "2024-01-01T00:00:00Z",
};
const STORY = {
  id: "story-1",
  title: "The engine",
  content: "She wrote the notes.",
  date: "1843",
  linkedMemberIds: ["ada"],
  documentIds: [],
  createdAt: "2024-01-01T00:00:00Z",
  updatedAt: "2024-01-01T00:00:00Z",
};
const TASK = {
  id: "task-1",
  title: "Find the baptism",
  notes: "",
  done: false,
  doneAt: null,
  linkedMemberIds: ["ada"],
  createdAt: "2024-01-01T00:00:00Z",
};

const tree = (changes: Partial<Workspace> = {}) =>
  useWorkspaceStore.setState({
    isReady: true,
    selectedTree: { id: "tree-1", name: "Family", role: "owner", ...changes },
  });

const open = (
  sheet: Partial<MemberSheetState> = {},
  { member = ADA, canEdit = true } = {},
) => {
  useMemberSheetStore.setState({
    openSheets: {
      "tree-1": {
        memberId: member.id,
        tab: "overview",
        mode: "view",
        ...sheet,
      },
    },
  });
  render(
    <MemberSheet isOpen onClose={() => {}} member={member} canEdit={canEdit} />,
  );
};

const tabNames = () =>
  screen.queryAllByRole("tab").map((tab) => tab.textContent);
const addButtons = () =>
  screen
    .queryAllByRole("button", { name: /^Add/ })
    .map((button) => button.textContent);
const openMenu = async () => {
  fireEvent.pointerDown(screen.getByRole("button", { name: "More actions" }), {
    button: 0,
    ctrlKey: false,
  });
  await screen.findByRole("menu");
};

beforeEach(() => {
  tree();
  useMemberStore.setState({
    members: [ADA, GEORGE],
    detailLoadedIds: new Set(["ada", "george", "x"]),
    fetchMemberDetail: vi.fn().mockResolvedValue(undefined),
  });
  useEventStore.setState({ events: [EVENT], initialized: true });
  useStoryStore.setState({ stories: [STORY], initialized: true });
  useTaskStore.setState({ tasks: [TASK], initialized: true });
  useDocumentStore.setState({ documents: [], initialized: true });
  useGalleryStore.setState({ galleryImages: [], initialized: true });
  useIdentityLinkStore.setState({
    linksByMember: {},
    claimsByMember: {},
    loadForMember: vi.fn().mockResolvedValue(undefined),
  });
});

describe("MemberSheet", () => {
  it("offers no way out of a new member's form that drops the input", () => {
    render(
      <MemberSheet
        isOpen
        onClose={() => {}}
        member={{ ...ADA, id: "temp-new-1", firstName: "" }}
        isNewMember
      />,
    );

    expect(screen.queryByRole("button", { name: "View" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Save and add another" }),
    ).toBeVisible();
  });

  it("titles the panel with the person", () => {
    open();
    expect(screen.getByRole("dialog", { name: "Ada Lovelace" })).toBeVisible();
    expect(screen.getByText(/1815 – .*1852 · aged 37/)).toBeVisible();
  });

  it("leaves tabs without content out while reading", () => {
    // Citing documents and adding tasks is for editors.
    tree({ role: "viewer" });
    open({}, { canEdit: false });
    expect(tabNames()).toEqual(["Overview", "Timeline4", "Research1"]);
  });

  it("has no tabs for someone nothing else is known about", () => {
    tree({ role: "viewer" });
    open(
      { tab: "media" },
      {
        member: { ...ADA, id: "x", date: { birth: "", death: null } },
        canEdit: false,
      },
    );
    expect(tabNames()).toEqual([]);
    expect(screen.getByText("Key facts")).toBeVisible();
    // The link still says what was asked for.
    expect(useMemberSheetStore.getState().openSheets["tree-1"].tab).toBe(
      "media",
    );
  });

  it("offers adding things only while editing", () => {
    open({ tab: "timeline" });
    expect(addButtons()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Edit event" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(addButtons()).toEqual(["Add event", "Add story"]);
    expect(screen.getByRole("button", { name: "Edit event" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Edit" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Sources/ }), {
      button: 0,
    });
    expect(addButtons()).toEqual(["Add photo", "Add"]);
    expect(useMemberSheetStore.getState().openSheets["tree-1"]).toMatchObject({
      tab: "media",
      mode: "edit",
    });
  });

  it("keeps view-only areas readable while editing the rest", () => {
    tree({ role: "editor", read_only: ["stories", "gallery", "sources"] });
    open({ tab: "timeline", mode: "edit" });

    expect(addButtons()).toEqual(["Add event"]);
    expect(screen.getByText("The engine")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Edit story" })).toBeNull();
    expect(screen.queryByRole("tab", { name: /Sources/ })).toBeNull();
  });

  it("shows the family's births and deaths only on request", () => {
    open({ tab: "timeline" });
    expect(screen.queryByText("Father George died")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Family/ }));
    expect(screen.getByText("Father George died")).toBeVisible();
    // Born before her, so not part of her life.
    expect(screen.queryByText("Father George born")).toBeNull();
  });

  it("keeps what was typed while looking at another tab", async () => {
    open({ mode: "edit" });
    fireEvent.change(screen.getByLabelText("First name"), {
      target: { value: "Augusta" },
    });
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Timeline/ }), {
      button: 0,
    });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Overview" }), {
      button: 0,
    });
    expect(screen.getByLabelText("First name")).toHaveValue("Augusta");
  });

  it("asks before deleting from the menu", async () => {
    open();
    await openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete person…" }));
    await waitFor(() =>
      expect(screen.getByRole("alertdialog")).toBeInTheDocument(),
    );
  });

  it("forces view mode when the person can't be edited", async () => {
    open({ mode: "edit" }, { canEdit: false });

    expect(screen.queryByLabelText("First name")).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    await openMenu();
    expect(screen.getByRole("menuitem", { name: "Copy link" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: /Delete/ })).toBeNull();
  });
});
