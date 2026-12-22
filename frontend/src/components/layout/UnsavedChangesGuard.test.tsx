import type { ReactElement } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentDialog } from "@/components/shared/member-sheet/DocumentDialog";
import { DocumentFileTextDialog } from "@/components/shared/member-sheet/DocumentFileTextDialog";
import { ImageLightbox } from "@/components/shared/member-sheet/ImageLightbox";
import { StoryDialog } from "@/components/shared/member-sheet/StoryDialog";
import { TaskDialog } from "@/components/shared/member-sheet/TaskDialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ImageSheet } from "@/components/view/gallery-view/ImageSheet";
import { EventDialog } from "@/components/view/timeline-view/EventDialog";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { useEventStore } from "@/hooks/useEventStore";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useStoryStore } from "@/hooks/useStoryStore";
import { useTaskStore } from "@/hooks/useTaskStore";
import { useUnsavedChangesStore } from "@/hooks/useUnsavedChangesStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import type { Document } from "@/types/document";
import type { GalleryImage } from "@/types/gallery";
import type { Member } from "@/types/member";
import { UnsavedChangesGuard } from "./UnsavedChangesGuard";

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
vi.mock("@/components/shared/member-sheet/DocumentFilePreview", () => ({
  DocumentFilePreview: () => null,
}));

const ANNA: Member = {
  id: "anna",
  gender: "f",
  academicTitle: null,
  firstName: "Anna",
  middleNames: null,
  baptismalName: null,
  lastName: "Berg",
  maidenName: null,
  imageData: null,
  date: { birth: "1900-01-01", death: null },
  deceased: false,
  adopted: false,
  parents: { paternalParent: null, maternalParent: null },
  additionalData: null,
  birthplace: null,
  hometown: null,
  cemetery: null,
  placesLived: [],
  isCollapsed: false,
  position: { x: 0, y: 0 },
};

const FILE = {
  id: "file",
  kind: "file" as const,
  filename: "letter.txt",
  url: "/media/letter.txt",
  mimeType: "text/plain",
  size: 1,
  createdAt: "2026-01-01T00:00:00Z",
  hasText: true,
  transcriptionStatus: null,
  transcriptionError: null,
};

const DOCUMENT: Document = {
  id: "document",
  title: "Letter",
  description: "Old",
  documentDate: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  files: [FILE],
  memberIds: [],
  eventIds: [],
  storyIds: [],
};

const IMAGE: GalleryImage = {
  id: "image",
  title: "Portrait",
  description: "",
  imageData: "/media/portrait.png",
  linkedMemberIds: [],
  memberLinks: [],
  unknownFaces: [
    {
      id: "face",
      galleryImageId: "image",
      x: 0.4,
      y: 0.4,
      w: 0.2,
      h: 0.2,
      taskId: "task",
      createdAt: "2026-01-01T00:00:00Z",
    },
  ],
  createdAt: "",
  uploadedAt: "2026-01-01T00:00:00Z",
};

const save = vi.fn();
const onClose = vi.fn();
const closed = (open: boolean) => {
  if (!open) onClose();
};

interface Case {
  dialog: ReactElement;
  /** The field to edit, once it can be. */
  field: () => Promise<HTMLElement>;
  saveName: string;
  /** Closing it from inside, besides Esc and a click outside. */
  buttons: string[];
}

const CASES: Record<string, Case> = {
  story: {
    dialog: (
      <StoryDialog
        open
        onOpenChange={closed}
        story={{
          id: "story",
          title: "Harvest",
          content: "Old",
          date: null,
          linkedMemberIds: [ANNA.id],
          documentIds: [],
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        }}
      />
    ),
    field: () => screen.findByDisplayValue("Old"),
    saveName: "Update",
    buttons: ["Cancel", "Close"],
  },
  task: {
    dialog: (
      <TaskDialog
        open
        onOpenChange={closed}
        task={{
          id: "task",
          title: "Find the baptism",
          notes: "Old",
          done: false,
          doneAt: null,
          linkedMemberIds: [],
          createdAt: "2026-01-01T00:00:00Z",
        }}
      />
    ),
    field: () => screen.findByDisplayValue("Old"),
    saveName: "Update",
    buttons: ["Cancel", "Close"],
  },
  event: {
    dialog: (
      <EventDialog
        open
        onOpenChange={closed}
        event={{
          id: "event",
          eventType: "Harvest feast",
          date: "1920",
          location: null,
          description: "Old",
          linkedMemberIds: [ANNA.id],
          documentIds: [],
          createdAt: "2026-01-01T00:00:00Z",
        }}
      />
    ),
    field: () => screen.findByDisplayValue("Old"),
    saveName: "Update",
    buttons: ["Cancel", "Close"],
  },
  document: {
    dialog: <DocumentDialog open onOpenChange={closed} document={DOCUMENT} />,
    field: () => screen.findByDisplayValue("Old"),
    saveName: "Save",
    buttons: ["Cancel", "Close"],
  },
  "document text": {
    dialog: (
      <DocumentFileTextDialog
        open
        onOpenChange={closed}
        documentId={DOCUMENT.id}
        file={FILE}
      />
    ),
    field: async () => {
      if (!screen.queryByRole("textbox"))
        fireEvent.click(
          await screen.findByRole("button", { name: "Edit text" }),
        );
      return screen.findByRole("textbox");
    },
    saveName: "Save",
    buttons: ["Close"],
  },
  photo: {
    dialog: <ImageSheet isOpen onClose={onClose} image={IMAGE} />,
    field: () => screen.findByDisplayValue("Portrait"),
    saveName: "Save",
    buttons: ["Close"],
  },
  "photo in the viewer": {
    dialog: <ImageLightbox images={[IMAGE]} startIndex={0} onClose={onClose} />,
    field: async () => {
      const edit = screen.queryByRole("button", { name: "Edit photo" });
      if (edit) fireEvent.click(edit);
      return screen.findByDisplayValue("Portrait");
    },
    saveName: "Save",
    buttons: ["Close image"],
  },
};

const question = () =>
  screen.queryByRole("alertdialog", { name: "Unsaved changes" });

const show = async (name: string) => {
  const { dialog, field } = CASES[name];
  render(
    <TooltipProvider>
      {dialog}
      <UnsavedChangesGuard />
    </TooltipProvider>,
  );
  return field();
};

const edit = async (name: string) => {
  const field = await show(name);
  act(() => field.focus());
  fireEvent.change(field, { target: { value: "New" } });
  return field;
};

const pressEscape = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

const answer = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

describe("closing a dialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    save.mockReset().mockResolvedValue(undefined);
    useWorkspaceStore.setState({
      selectedTree: { id: "tree", name: "Family", role: "owner" },
    });
    useMemberStore.setState({ members: [ANNA] });
    useStoryStore.setState({ updateStory: save });
    useTaskStore.setState({ updateTask: save });
    useEventStore.setState({ updateEvent: save, addEvent: save });
    useDocumentStore.setState({
      documents: [DOCUMENT],
      initialized: true,
      updateDocument: save,
      loadFileText: vi.fn().mockResolvedValue({
        markdown: "Old",
        machineMarkdown: null,
        source: "manual",
        aiVersionWaiting: false,
      }),
      saveFileText: save,
    });
    useGalleryStore.setState({
      galleryImages: [IMAGE],
      updateGalleryImage: save,
    });
    useUnsavedChangesStore.setState({
      guards: {},
      pendingNav: null,
      dialogOpen: false,
      closingId: null,
    });
  });

  describe.each(Object.keys(CASES))("%s", (name) => {
    it("asks before Escape drops a change, and staying keeps text and focus", async () => {
      const field = await edit(name);
      pressEscape();
      expect(question()).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Stay" })).toHaveFocus();

      await answer("Stay");
      await waitFor(() => expect(question()).not.toBeInTheDocument());
      expect(field).toHaveValue("New");
      await waitFor(() => expect(field).toHaveFocus());
      expect(onClose).not.toHaveBeenCalled();
    });

    it.each(CASES[name].buttons)("asks before %s drops a change", async (b) => {
      await edit(name);
      fireEvent.click(screen.getByRole("button", { name: b }));
      expect(question()).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();

      await answer("Discard");
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(save).not.toHaveBeenCalled();
    });

    it("closes without asking when nothing changed", async () => {
      await show(name);
      fireEvent.click(
        screen.getByRole("button", { name: CASES[name].buttons[0] }),
      );
      expect(question()).not.toBeInTheDocument();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("saves without asking", async () => {
      await edit(name);
      await answer(CASES[name].saveName);
      expect(save).toHaveBeenCalledTimes(1);
      expect(question()).not.toBeInTheDocument();
    });

    it("can save from the question, and stays open when that fails", async () => {
      save.mockRejectedValueOnce(new Error("offline"));
      const field = await edit(name);
      fireEvent.click(
        screen.getByRole("button", { name: CASES[name].buttons[0] }),
      );
      await answer("Save");
      expect(save).toHaveBeenCalledTimes(1);
      expect(onClose).not.toHaveBeenCalled();
      expect(field).toHaveValue("New");

      await waitFor(() => expect(question()).not.toBeInTheDocument());
      fireEvent.click(
        screen.getByRole("button", { name: CASES[name].buttons[0] }),
      );
      await answer("Save");
      expect(save).toHaveBeenCalledTimes(2);
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("asks when clicking outside", async () => {
    await edit("task");
    // The dialog starts listening for outside clicks a tick after it opens.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const overlay = document.querySelector('[data-slot="dialog-overlay"]')!;
    await act(async () => {
      fireEvent.pointerDown(overlay, { button: 0 });
      fireEvent.click(overlay);
    });
    expect(question()).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("asks before cancelling an edited document text", async () => {
    await edit("document text");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(question()).toBeInTheDocument();
    await answer("Discard");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("asks before closing only the editor of the photo viewer", async () => {
    await edit("photo in the viewer");
    fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
    expect(question()).toBeInTheDocument();
    await answer("Discard");
    expect(screen.queryByDisplayValue("New")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("goes back to the dialog when no field had the focus", async () => {
    await edit("task");
    act(() => (document.activeElement as HTMLElement).blur());
    pressEscape();
    await answer("Stay");
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveFocus());
  });

  it("asks when only the date of a new story was changed", async () => {
    render(
      <>
        <StoryDialog open onOpenChange={closed} />
        <UnsavedChangesGuard />
      </>,
    );
    fireEvent.change(screen.getByLabelText(/1942-06/), {
      target: { value: "1920" },
    });
    pressEscape();
    expect(question()).toBeInTheDocument();
  });

  it("keeps a link that was typed but not added yet", async () => {
    await show("document");
    fireEvent.click(screen.getByRole("button", { name: "Add link" }));
    fireEvent.change(screen.getByPlaceholderText(/https/), {
      target: { value: "https://archive.example/1" },
    });
    pressEscape();
    await answer("Save");
    expect(save.mock.calls[0][3].addedLinks).toEqual([
      { url: "https://archive.example/1", label: undefined },
    ]);
    expect(onClose).toHaveBeenCalled();
  });

  it("does not store an incomplete entry from the question", async () => {
    const field = await edit("task");
    fireEvent.change(screen.getByLabelText(/title/i), {
      target: { value: "" },
    });
    pressEscape();
    await answer("Save");
    expect(save).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(field).toHaveValue("New");
  });

  it("drops the question once a running save has finished", async () => {
    let finish = () => {};
    save.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    await edit("task");
    await answer("Update");
    pressEscape();
    expect(question()).toBeInTheDocument();
    await answer("Save");
    await act(async () => finish());
    expect(save).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalled();
  });

  it("does not ask after naming a face, which is stored at once", async () => {
    useGalleryStore.setState({
      resolveUnknownFace: vi.fn().mockResolvedValue(undefined),
    });
    await show("photo");
    fireEvent.click(
      screen.getByRole("button", { name: "Identify this person" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Anna Berg/ }));
    await screen.findByRole("button", { name: "Open Anna Berg" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(question()).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalled();
  });

  it("only drops the closed dialog's changes", async () => {
    const requestSave = vi.fn().mockResolvedValue(true);
    useUnsavedChangesStore.getState().register("form behind", { requestSave });
    await edit("task");
    pressEscape();
    await answer("Discard");
    expect(Object.keys(useUnsavedChangesStore.getState().guards)).toEqual([
      "form behind",
    ]);
    expect(requestSave).not.toHaveBeenCalled();
  });
});
