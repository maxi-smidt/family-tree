import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  // The portrait sits in the panel's header, outside the form.
  const renderWithPhoto = () => {
    const photoSlot = document.body.appendChild(document.createElement("div"));
    render(<EditMode member={MEMBER} photoSlot={photoSlot} />);
  };

  beforeEach(() => {
    URL.revokeObjectURL = vi.fn();
    useMemberStore.setState({ members: [MEMBER] });
    useWorkspaceStore.setState({ selectedTree: TREE });
    useGalleryStore.setState({ galleryImages: [], initialized: true });
  });

  it("opens the file picker directly when the member has no linked photos", () => {
    renderWithPhoto();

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
    renderWithPhoto();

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
    renderWithPhoto();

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

describe("EditMode", () => {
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
    const { container } = render(<EditMode member={MEMBER} formId="form" />);
    expect(container.querySelectorAll("#form-additionalData")).toHaveLength(n);
  });

  it("offers rarely used names behind buttons until they are filled", async () => {
    useMemberStore.setState({ members: [MEMBER] });
    useWorkspaceStore.setState({ selectedTree: TREE });
    render(<EditMode member={{ ...MEMBER, maidenName: "Byron" }} />);

    expect(screen.getByLabelText("Maiden name")).toHaveValue("Byron");
    expect(screen.queryByLabelText("Middle names")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Middle names" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Middle names")).toHaveFocus(),
    );
  });

  it("shows relatives but leaves changing them to the tree", () => {
    const father = { ...MEMBER, id: "father", firstName: "George" };
    const member = {
      ...MEMBER,
      parents: { paternalParent: father.id, maternalParent: null },
    };
    useMemberStore.setState({ members: [member, father] });
    useWorkspaceStore.setState({ selectedTree: TREE });
    render(<EditMode member={member} />);

    expect(screen.getByText("George")).toBeVisible();
    expect(screen.getByText(/Change relationships in the tree/)).toBeVisible();
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
