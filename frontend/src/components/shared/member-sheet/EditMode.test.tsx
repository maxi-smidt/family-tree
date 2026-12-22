import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import type { GalleryImage } from "@/types/gallery";
import type { Member } from "@/types/member";
import type { Workspace } from "@/types/workspace";
import { EditMode } from "./EditMode";

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("@/hooks/useMediaUrl", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useMediaUrl")>(
    "@/hooks/useMediaUrl",
  );
  return {
    ...actual,
    fetchMediaObjectUrl: vi.fn().mockResolvedValue("blob:mock-object-url"),
  };
});

// Stub the Records children so the test exercises only the lazy-mount wiring,
// not each domain section's own data loading.
vi.mock("./MemberPhotos", () => ({
  MemberPhotos: () => <div data-testid="records-child">photos</div>,
}));
vi.mock("./MemberEvents", () => ({
  MemberEvents: () => <div data-testid="records-events" />,
}));
vi.mock("./MemberStories", () => ({
  MemberStories: () => <div data-testid="records-stories" />,
}));
vi.mock("./MemberDocuments", () => ({
  MemberDocuments: () => <div data-testid="records-documents" />,
}));
vi.mock("./MemberDiseases", () => ({
  MemberDiseases: () => <div data-testid="records-diseases" />,
}));
vi.mock("./MemberTasks", () => ({
  MemberTasks: () => <div data-testid="records-tasks" />,
}));
vi.mock("./IdentityLinksPanel", () => ({ IdentityLinksPanel: () => null }));

const TREE: Workspace = {
  id: "tree-1",
  name: "Workspace",
  role: "owner",
  restrictions: [],
};
const MEMBER: Member = {
  id: "member-1",
  gender: "f",
  academicTitle: null,
  firstName: "Ada",
  middleNames: null,
  baptismalName: null,
  lastName: "Lovelace",
  maidenName: null,
  imageData: null,
  deceased: false,
  adopted: false,
  date: { birth: "1815-12-10", death: null },
  parents: { paternalParent: null, maternalParent: null },
  additionalData: null,
  birthplace: null,
  hometown: null,
  cemetery: null,
  placesLived: [],
  isCollapsed: false,
  position: { x: 0, y: 0 },
};

describe("EditMode records tab", () => {
  beforeEach(() => {
    useMemberStore.setState({ members: [MEMBER] });
    useWorkspaceStore.setState({ selectedTree: TREE });
  });

  // Regression for #767: a sheet restored directly onto Records (e.g. after a
  // page refresh) must show its content without a tab round-trip.
  it("mounts the Records content when opened directly on that tab", () => {
    render(
      <EditMode member={MEMBER} activeTab="records" onTabChange={() => {}} />,
    );
    expect(screen.getByTestId("records-child")).toBeInTheDocument();
  });

  it("does not mount the Records content while another tab is active", () => {
    render(
      <EditMode member={MEMBER} activeTab="identity" onTabChange={() => {}} />,
    );
    expect(screen.queryByTestId("records-child")).not.toBeInTheDocument();
  });
});

describe("EditMode profile picture avatar", () => {
  const LINKED_IMAGE: GalleryImage = {
    id: "image-1",
    imageData: "data:image/png;base64,abc",
    title: "Portrait",
    description: null,
    linkedMemberIds: [MEMBER.id],
    memberLinks: [],
    unknownFaces: [],
    createdAt: "2024-01-01T00:00:00Z",
    uploadedAt: "2024-01-01T00:00:00Z",
  };

  beforeEach(() => {
    URL.revokeObjectURL = vi.fn();
    useMemberStore.setState({ members: [MEMBER] });
    useWorkspaceStore.setState({ selectedTree: TREE });
    useGalleryStore.setState({ galleryImages: [], initialized: true });
  });

  it("opens the file picker directly when the member has no linked photos", () => {
    render(
      <EditMode member={MEMBER} activeTab="identity" onTabChange={() => {}} />,
    );

    const avatarTrigger = screen.getByRole("button", {
      name: "Change profile picture",
    });
    fireEvent.pointerDown(avatarTrigger, { pointerType: "mouse" });
    fireEvent.click(avatarTrigger);

    expect(screen.queryByText("Choose from gallery")).not.toBeInTheDocument();
  });

  it("offers upload vs. gallery choice when the member has linked photos", async () => {
    useGalleryStore.setState({
      galleryImages: [LINKED_IMAGE],
      initialized: true,
    });
    render(
      <EditMode member={MEMBER} activeTab="identity" onTabChange={() => {}} />,
    );

    const avatarTrigger = screen.getByRole("button", {
      name: "Change profile picture",
    });
    fireEvent.pointerDown(avatarTrigger, { pointerType: "mouse" });
    fireEvent.click(avatarTrigger);

    expect(await screen.findByText("Upload a photo")).toBeInTheDocument();
    expect(screen.getByText("Choose from gallery")).toBeInTheDocument();
  });

  it("opens the crop dialog after picking a linked gallery photo", async () => {
    useGalleryStore.setState({
      galleryImages: [LINKED_IMAGE],
      initialized: true,
    });
    render(
      <EditMode member={MEMBER} activeTab="identity" onTabChange={() => {}} />,
    );

    const avatarTrigger = screen.getByRole("button", {
      name: "Change profile picture",
    });
    fireEvent.pointerDown(avatarTrigger, { pointerType: "mouse" });
    fireEvent.click(avatarTrigger);
    fireEvent.click(await screen.findByText("Choose from gallery"));
    fireEvent.click(await screen.findByRole("button", { name: "Portrait" }));

    expect(await screen.findByText("Crop image")).toBeInTheDocument();
  });
});

describe("EditMode with view-only areas", () => {
  const CHILDREN: Record<string, string> = {
    gallery: "records-child",
    events: "records-events",
    stories: "records-stories",
    sources: "records-documents",
    diseases: "records-diseases",
    tasks: "records-tasks",
  };
  const AREAS = Object.keys(CHILDREN);

  const renderRecords = (tree: Partial<Workspace>) => {
    useMemberStore.setState({ members: [MEMBER] });
    useWorkspaceStore.setState({
      selectedTree: { ...TREE, role: "editor", ...tree },
    });
    render(
      <EditMode member={MEMBER} activeTab="records" onTabChange={() => {}} />,
    );
  };

  it.each(AREAS)("leaves %s out of the Records tab", (area) => {
    renderRecords({ read_only: [area] });
    for (const [other, testId] of Object.entries(CHILDREN)) {
      if (other === area)
        expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
      else expect(screen.getByTestId(testId)).toBeInTheDocument();
    }
  });

  it("has no Records tab when none of its areas can be edited", () => {
    renderRecords({
      read_only: AREAS.filter((area) => area !== "diseases"),
      restrictions: ["diseases"],
    });
    expect(
      screen.queryByRole("tab", { name: "Records" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Identity" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it.each([
    [[], 1],
    [["stories"], 0],
  ])("shows the notes editor only with Stories edit (%j)", (read_only, n) => {
    useWorkspaceStore.setState({
      selectedTree: {
        ...TREE,
        role: "editor",
        read_only: read_only as string[],
      },
    });
    const { container } = render(
      <EditMode
        member={MEMBER}
        formId="form"
        activeTab="life"
        onTabChange={() => {}}
      />,
    );
    expect(container.querySelectorAll("#form-additionalData")).toHaveLength(n);
  });
});
