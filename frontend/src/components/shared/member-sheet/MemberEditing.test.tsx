/**
 * Editing a person end to end: the real sheet, form and store against a fake
 * API that, like the real one, omits the detail-only fields from lists.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEventStore } from "@/hooks/useEventStore";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useStoryStore } from "@/hooks/useStoryStore";
import { useTaskStore } from "@/hooks/useTaskStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { WorkspaceService } from "@/services/WorkspaceService";
import { ListView } from "@/components/view/list-view/ListView";
import type { MemberDB, MemberUpdate, RelationDB } from "@/types/member";
import { openMember } from "@/utils/openMember";
import PersonPanel from "./PersonPanel";

vi.mock("@/services/WorkspaceService");
vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("./IdentityLinksPanel", () => ({ IdentityLinksPanel: () => null }));
vi.mock("./dialog/ImageCropDialog", () => ({
  ImageCropDialog: ({ onConfirm }: { onConfirm: (data: string) => void }) => (
    <button type="button" onClick={() => onConfirm(PORTRAIT)}>
      crop portrait
    </button>
  ),
}));

const PORTRAIT = "data:image/png;base64,abc";
const TREE_ID = "tree-1";
const NOTES = "Emigrated to Boston in 1902.";

function row(id: string, fields: Partial<MemberDB> = {}): MemberDB {
  return {
    id,
    gender: "f",
    academicTitle: null,
    firstName: id,
    middleNames: null,
    baptismalName: null,
    lastName: "Gruber",
    maidenName: null,
    imageData: null,
    dateOfBirth: null,
    dateOfDeath: null,
    deceased: false,
    adopted: false,
    additionalData: null,
    birthplace: null,
    hometown: null,
    cemetery: null,
    placesLived: null,
    isCollapsed: 0,
    positionX: 0,
    positionY: 0,
    ...fields,
  };
}

/** The fake API's database, and every member update it received. */
let db: Map<string, MemberDB>;
let relations: RelationDB[];
let updates: MemberUpdate[];

const anna = () => db.get("anna")!;
const child = (parentId: string): RelationDB => ({
  from_member_id: "anna",
  to_member_id: parentId,
  relation_type: "parent",
});

function applyUpdate(id: string, changes: MemberUpdate): MemberDB {
  const { paternalParentId, maternalParentId, ...fields } = changes;
  if (paternalParentId !== undefined || maternalParentId !== undefined) {
    relations = [paternalParentId, maternalParentId]
      .filter((parentId): parentId is string => !!parentId)
      .map(child);
  }
  const imageData = fields.imageData?.startsWith("data:")
    ? `/api/media/${TREE_ID}/stored.webp`
    : fields.imageData;
  const saved = {
    ...db.get(id)!,
    ...(JSON.parse(JSON.stringify(fields)) as Partial<MemberDB>),
    ...(imageData !== undefined && { imageData }),
  };
  db.set(id, saved);
  return { ...saved };
}

const surface = ({ additionalData: _, adopted: __, ...rest }: MemberDB) =>
  rest as MemberDB;

const refresh = () => act(() => useMemberStore.getState().refreshMembers());

beforeEach(async () => {
  vi.clearAllMocks();
  db = new Map([
    ["anna", row("anna", { additionalData: NOTES, adopted: true })],
    ["karl", row("karl", { gender: "m" })],
    ["josef", row("josef", { gender: "m" })],
  ]);
  relations = [child("karl")];
  updates = [];
  vi.mocked(WorkspaceService.getNeighborhood).mockImplementation(async () => ({
    members: [],
    relations: [],
    root_id: "",
    truncated: false,
    total_member_count: db.size,
  }));
  vi.mocked(WorkspaceService.getMembers).mockImplementation(async () =>
    [...db.values()].map(surface),
  );
  vi.mocked(WorkspaceService.getRelations).mockImplementation(async () => [
    ...relations,
  ]);
  vi.mocked(WorkspaceService.getDiseases).mockResolvedValue([]);
  vi.mocked(WorkspaceService.getMember).mockImplementation(async (_, id) => ({
    ...db.get(id)!,
  }));
  vi.mocked(WorkspaceService.updateMember).mockImplementation(
    async (_, id, changes) => {
      updates.push(changes);
      return applyUpdate(id, changes);
    },
  );
  useMemberStore.getState().clear();
  useMemberSheetStore.setState({ openSheets: {} });
  useWorkspaceStore.setState({
    isReady: true,
    selectedTree: {
      id: TREE_ID,
      name: "Workspace",
      role: "owner",
      restrictions: ["sources"],
    },
  });
  useEventStore.setState({ events: [], initialized: true });
  useStoryStore.setState({ stories: [], initialized: true });
  useTaskStore.setState({ tasks: [], initialized: true });
  useDocumentStore.setState({ documents: [], initialized: true });
  useGalleryStore.setState({ galleryImages: [], initialized: true });
  await useMemberStore.getState().refreshMembers();
});

/** The panel as MainPanel mounts it: on top of a page while someone is open. */
const Panel = () =>
  useMemberSheetStore((s) => !!s.openSheets[TREE_ID]) ? <PersonPanel /> : null;

const editAnna = () => {
  openMember("anna", { mode: "edit" });
  render(<Panel />);
};

const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const openTab = (name: string) =>
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
const toggleMode = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
/** Leaving edit mode saves at once instead of waiting for the autosave. */
const done = async () => {
  toggleMode("Done");
  await screen.findByRole("button", { name: "Edit" });
};
const formReady = () => screen.findByLabelText(/first name/i);

async function editAnnaFromList() {
  render(
    <>
      <ListView />
      <Panel />
    </>,
  );
  const table = within(screen.getByRole("table"));
  const annaRow = table.getByRole("button", { name: /^anna/ }).closest("tr")!;
  fireEvent.pointerDown(
    within(annaRow).getByRole("button", { name: /menu/i }),
    {
      button: 0,
      ctrlKey: false,
    },
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: /edit/i }));
  await formReady();
}

describe("editing a person", () => {
  it("keeps the notes when edited from the list", async () => {
    await editAnnaFromList();
    openTab("Life");
    expect(await screen.findByLabelText(/notes/i)).toHaveValue(NOTES);

    openTab("Identity");
    type(/first name/i, "Annemarie");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(anna().firstName).toBe("Annemarie"));
    expect(anna()).toMatchObject({ additionalData: NOTES, adopted: true });
    expect(updates).toEqual([{ firstName: "Annemarie" }]);
  });

  it("keeps the list's form open when the person leaves the loaded window", async () => {
    await editAnnaFromList();
    type(/first name/i, "Annemarie");
    vi.mocked(WorkspaceService.getMembers).mockResolvedValue([
      surface(db.get("karl")!),
    ]);
    await refresh();
    expect(await formReady()).toHaveValue("Annemarie");
    await done();
    expect(updates).toEqual([{ firstName: "Annemarie" }]);
  });

  it("keeps the notes when editing resumes after a save", async () => {
    editAnna();
    await formReady();
    type(/first name/i, "Annemarie");
    await done();
    toggleMode("Edit");
    openTab("Life");
    expect(await screen.findByLabelText(/notes/i)).toHaveValue(NOTES);
    openTab("Identity");
    type(/last name/i, "Huber");
    await done();

    expect(anna()).toMatchObject({
      firstName: "Annemarie",
      lastName: "Huber",
      additionalData: NOTES,
      adopted: true,
    });
    expect(updates).toEqual([
      { firstName: "Annemarie" },
      { lastName: "Huber" },
    ]);
  });

  it("undoes only what a save changed", async () => {
    editAnna();
    await formReady();
    type(/first name/i, "Annemarie");
    await done();
    toggleMode("Edit");
    type(/last name/i, "Huber");
    await done();
    updates = [];

    await act(() => useMemberStore.getState().undo());
    await act(() => useMemberStore.getState().undo());

    expect(updates).toEqual([{ lastName: "Gruber" }, { firstName: "anna" }]);
    expect(anna()).toMatchObject({
      firstName: "anna",
      lastName: "Gruber",
      additionalData: NOTES,
      adopted: true,
    });
  });

  it("saves text typed while an earlier save is still running", async () => {
    let finishSave = () => {};
    vi.mocked(WorkspaceService.updateMember).mockImplementationOnce(
      async (_, id, changes) => {
        updates.push(changes);
        await new Promise<void>((resolve) => (finishSave = resolve));
        return applyUpdate(id, changes);
      },
    );
    editAnna();
    await formReady();
    type(/first name/i, "Anne");
    await waitFor(() => expect(updates).toHaveLength(1), { timeout: 3000 });
    type(/first name/i, "Annemarie ");
    openTab("Life");
    fireEvent.change(await screen.findByLabelText(/notes/i), {
      target: { value: `${NOTES} Returned in 1910.` },
    });
    await act(async () => finishSave());

    expect(screen.getByLabelText(/notes/i)).toHaveValue(
      `${NOTES} Returned in 1910.`,
    );
    await waitFor(() => expect(updates).toHaveLength(2), { timeout: 3000 });
    expect(updates[1]).toEqual({
      firstName: "Annemarie",
      additionalData: `${NOTES} Returned in 1910.`,
    });
    openTab("Identity");
    // The API trims, the form doesn't: the next word may be on its way.
    expect(await formReady()).toHaveValue("Annemarie ");
  });

  it("does not offer notes that could not be loaded, until a retry works", async () => {
    vi.mocked(WorkspaceService.getMember).mockRejectedValueOnce(
      new Error("offline"),
    );
    editAnna();
    await formReady();
    expect(screen.getByRole("alert")).toHaveTextContent(/could not be loaded/);
    openTab("Life");
    expect(
      await screen.findByText(/notes can be edited once/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /notes/i })).toBeNull();

    // Unrelated edits still work, and typed text survives the retry.
    openTab("Identity");
    type(/first name/i, "Annemarie");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(await formReady()).toHaveValue("Annemarie");
    openTab("Life");
    expect(await screen.findByLabelText(/notes/i)).toHaveValue(NOTES);
    await done();
    expect(updates).toEqual([{ firstName: "Annemarie" }]);
    expect(anna().additionalData).toBe(NOTES);
  });

  it("uploads a new portrait once", async () => {
    editAnna();
    await formReady();
    fireEvent.click(screen.getByText("crop portrait"));
    await waitFor(() => expect(updates).toHaveLength(1), { timeout: 3000 });
    type(/first name/i, "Annemarie");
    await done();

    expect(updates).toEqual([
      { imageData: PORTRAIT },
      { firstName: "Annemarie" },
    ]);
    expect(anna().imageData).toBe(`/api/media/${TREE_ID}/stored.webp`);

    // Undoing both leaves no portrait; redoing reuses the stored file.
    updates = [];
    const store = useMemberStore.getState();
    await act(() => store.undo());
    await act(() => store.undo());
    expect(anna().imageData).toBeNull();
    await act(() => store.redo());
    expect(updates[updates.length - 1]).toEqual({
      imageData: `/api/media/${TREE_ID}/stored.webp`,
    });
  });

  it("does not revert parents somebody else changed meanwhile", async () => {
    editAnna();
    await formReady();
    relations = [child("josef")];
    type(/first name/i, "Annemarie");
    await done();
    toggleMode("Edit");
    type(/last name/i, "Huber");
    await done();
    expect(relations).toEqual([child("josef")]);
    expect(updates).toEqual([
      { firstName: "Annemarie" },
      { lastName: "Huber" },
    ]);
  });

  it("follows other people's edits without touching a field being edited", async () => {
    editAnna();
    await formReady();
    type(/first name/i, "Annemarie");
    applyUpdate("anna", {
      firstName: "Ann",
      lastName: "Huber",
      additionalData: "New notes",
    });
    relations = [child("josef")];
    await refresh();

    expect(await formReady()).toHaveValue("Annemarie");
    expect(screen.getByLabelText(/last name/i)).toHaveValue("Huber");
    openTab("Life");
    await waitFor(() =>
      expect(screen.getByLabelText(/notes/i)).toHaveValue("New notes"),
    );
    await done();
    expect(updates).toEqual([{ firstName: "Annemarie" }]);
    expect(relations).toEqual([child("josef")]);
  });

  it("never writes notes and portrait the API withholds", async () => {
    vi.mocked(WorkspaceService.getMember).mockImplementation(async (_, id) => ({
      ...db.get(id)!,
      additionalData: null,
      imageData: null,
    }));
    db.set("anna", { ...anna(), imageData: "/api/media/tree-1/old.webp" });
    editAnna();
    await formReady();
    type(/first name/i, "Annemarie");
    await done();
    expect(updates).toEqual([{ firstName: "Annemarie" }]);
  });
});
