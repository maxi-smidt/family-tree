import { act, fireEvent, render, screen } from "@testing-library/react";
import { UnsavedChangesGuard } from "@/components/layout/UnsavedChangesGuard";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import type { GalleryImage, GalleryImageDB } from "@/types/gallery";
import type { Member } from "@/types/member";
import type { Workspace } from "@/types/workspace";
import { MemberPhotos } from "./MemberPhotos";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

const TREE: Workspace = { id: "tree-1", name: "Workspace", role: "owner" };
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

const IMAGE: GalleryImageDB = {
  id: "",
  imageData: "data:image/png;base64,abc",
  title: "Portrait",
  description: null,
  createdAt: "2024-01-01T00:00:00Z",
  uploadedAt: "2024-01-01T00:00:00Z",
};

type AddGalleryImage = ReturnType<
  typeof useGalleryStore.getState
>["addGalleryImage"];

describe("MemberPhotos", () => {
  let addGalleryImage: AddGalleryImage;

  beforeEach(() => {
    vi.clearAllMocks();
    // The real action uploads then refreshes galleryImages from the server;
    // this fake mirrors just the observable effect MemberPhotos depends on —
    // the new image appearing in store state right after the promise resolves.
    addGalleryImage = vi.fn(
      async ({ linkedMemberIds }: { linkedMemberIds: string[] }) => {
        const id = "uploaded-image-1";
        const image: GalleryImage = {
          ...IMAGE,
          id,
          linkedMemberIds,
          memberLinks: linkedMemberIds.map((memberId) => ({
            memberId,
            x: null,
            y: null,
            w: null,
            h: null,
          })),
          unknownFaces: [],
        };
        useGalleryStore.setState((state) => ({
          galleryImages: [...state.galleryImages, image],
        }));
        return id;
      },
    );
    useGalleryStore.setState({
      galleryImages: [],
      initialized: false,
      addGalleryImage,
    });
    useMemberStore.setState({ members: [MEMBER] });
    useWorkspaceStore.setState({ selectedTree: TREE });
  });

  it("opens existing photos in the shared read-only viewer from member editing", () => {
    useGalleryStore.setState({
      galleryImages: [
        {
          ...IMAGE,
          id: "existing",
          description: "Member photo description",
          linkedMemberIds: [MEMBER.id],
          memberLinks: [
            { memberId: MEMBER.id, x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
          ],
          unknownFaces: [],
        },
      ],
    });
    render(<MemberPhotos member={MEMBER} />);
    fireEvent.click(screen.getByRole("button", { name: "Portrait" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByText("Member photo description")).toBeVisible();
    expect(screen.getByLabelText("Face tag for Ada Lovelace")).toHaveClass(
      "opacity-0",
    );
    expect(
      screen.queryByRole("button", { name: "Save" }),
    ).not.toBeInTheDocument();
  });

  it("opens face tagging after an edit-view photo upload", async () => {
    const { container } = render(<MemberPhotos member={MEMBER} />);
    const fileInput = container.querySelector('input[type="file"]');
    const file = new File([new Uint8Array([1, 2, 3])], "portrait.png", {
      type: "image/png",
    });

    expect(fileInput).not.toBeNull();
    fireEvent.change(fileInput as HTMLInputElement, {
      target: { files: [file] },
    });

    expect(
      await screen.findByRole("button", { name: "Done tagging" }),
    ).toBeInTheDocument();
    expect(addGalleryImage).toHaveBeenCalledWith(
      expect.objectContaining({
        file,
        linkedMemberIds: [MEMBER.id],
        title: "portrait",
      }),
    );
  });

  it("goes on to the next uploaded photo after saving from the question", async () => {
    let uploads = 0;
    useGalleryStore.setState({
      addGalleryImage: vi.fn(async ({ title }) => {
        const id = `upload-${++uploads}`;
        useGalleryStore.setState((state) => ({
          galleryImages: [
            ...state.galleryImages,
            {
              ...IMAGE,
              id,
              title,
              linkedMemberIds: [],
              memberLinks: [],
              unknownFaces: [],
            },
          ],
        }));
        return id;
      }),
      updateGalleryImage: vi.fn().mockResolvedValue(undefined),
    });
    const { container } = render(
      <>
        <MemberPhotos member={MEMBER} />
        <UnsavedChangesGuard />
      </>,
    );
    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: {
        files: ["first", "second"].map(
          (name) => new File(["x"], `${name}.png`, { type: "image/png" }),
        ),
      },
    });
    fireEvent.change(await screen.findByDisplayValue("first"), {
      target: { value: "Wedding" },
    });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    const question = screen.getByRole("alertdialog");
    await act(async () => {
      fireEvent.click(
        [...question.querySelectorAll("button")].find((button) =>
          button.textContent?.startsWith("Save"),
        )!,
      );
    });
    expect(useGalleryStore.getState().updateGalleryImage).toHaveBeenCalledWith(
      "upload-1",
      expect.objectContaining({ title: "Wedding" }),
    );
    expect(await screen.findByDisplayValue("second")).toBeInTheDocument();
  });
});
