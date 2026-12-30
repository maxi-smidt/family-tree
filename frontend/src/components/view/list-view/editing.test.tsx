import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  renderWithProviders,
  screen,
  waitFor,
  within,
} from "@/test/utils";
import { makeMember } from "@/test/family";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useGeocodeStore } from "@/hooks/useGeocodeStore";
import { useListSettings } from "@/hooks/useListSettings";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useSectionStore } from "@/hooks/useSectionStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { WorkspaceService } from "@/services/WorkspaceService";
import { ListView } from "./ListView";

vi.mock("@/utils/canvasUtils", () => ({
  getCroppedImg: () => "data:image/jpeg;base64,cropped",
}));
// Cropping itself needs a real layout.
vi.mock("react-image-crop", () => ({
  ReactCrop: ({
    onChange,
    onComplete,
    children,
  }: {
    onChange: (crop: object) => void;
    onComplete: (crop: object) => void;
    children: React.ReactNode;
  }) => (
    <div>
      <button
        type="button"
        onClick={() => {
          onChange({ width: 10, height: 10 });
          onComplete({ width: 10, height: 10 });
        }}
      >
        select area
      </button>
      {children}
    </div>
  ),
}));

const PEOPLE = [
  makeMember("Anna", { birthplace: "Linz", hometown: "Wels" }),
  makeMember("Berta", { birthplace: "Wels" }),
];
const LINZ = {
  lat: 48.3,
  lon: 14.3,
  display_name: "Linz, Oberösterreich, 4010, Österreich",
};

const updateMemberPartial = vi.fn();
const preview = vi.spyOn(WorkspaceService, "geocodePreview");
const search = vi.spyOn(WorkspaceService, "geocodeSearch");
const override = vi.spyOn(WorkspaceService, "geocodeOverride");
const resolve = vi.spyOn(WorkspaceService, "geocodeLocations");

const cell = (person: string, column: string) =>
  document.querySelector<HTMLElement>(
    `[data-row="${person}"][data-column="${column}"]`,
  )!;

function renderList(tree: object = {}) {
  useWorkspaceStore.setState({
    selectedTree: {
      id: "tree-1",
      name: "Test",
      role: "owner",
      ...tree,
    } as never,
    isReady: true,
  });
  renderWithProviders(<ListView />);
  fireEvent.click(screen.getByRole("button", { name: "Edit in table" }));
}

function typePlace(person: string, column: string, value: string) {
  fireEvent.doubleClick(cell(person, column));
  const input = within(cell(person, column)).getByRole("combobox");
  fireEvent.change(input, { target: { value } });
  return input;
}

beforeEach(() => {
  vi.clearAllMocks();
  updateMemberPartial.mockResolvedValue(undefined);
  preview.mockImplementation(async (_, query) => ({
    query,
    ...LINZ,
    resolved: true,
    manual: false,
  }));
  search.mockResolvedValue([]);
  override.mockImplementation(async (_, { query, ...spot }) => ({
    ...spot,
    display_name: spot.display_name ?? null,
    query,
    resolved: true,
    manual: true,
  }));
  resolve.mockImplementation(async (_, locations) =>
    locations.map((query) => ({
      query,
      ...LINZ,
      resolved: query !== "Nowhere",
      manual: false,
    })),
  );
  useListSettings.setState(useListSettings.getInitialState(), true);
  useSectionStore.setState({ sections: [], initialized: true });
  useGeocodeStore.getState().clear();
  useGalleryStore.setState({ galleryImages: [], initialized: true });
  useMemberStore.setState({
    members: PEOPLE,
    loadFailed: false,
    updateMemberPartial,
  });
});

describe("Editing a place in the list", () => {
  it("keeps what was typed and looks it up on the map", async () => {
    renderList();
    const input = typePlace("Berta", "birthplace", "Linz ");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(updateMemberPartial).toHaveBeenCalledWith("Berta", {
      birthplace: "Linz",
    });
    expect(resolve).toHaveBeenCalledWith("tree-1", ["Linz"]);
    // Anna's cell has the same place.
    expect(
      await within(cell("Anna", "birthplace")).findByRole("img", {
        name: LINZ.display_name,
      }),
    ).toBeInTheDocument();
  });

  it("marks a place the map doesn't know", async () => {
    useMemberStore.setState({
      members: [...PEOPLE, makeMember("Carl", { birthplace: "Nowhere" })],
    });
    renderList();
    const input = typePlace("Berta", "birthplace", "Nowhere");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(
      await within(cell("Carl", "birthplace")).findByRole("img", {
        name: /not found/i,
      }),
    ).toBeInTheDocument();
  });

  it("offers the place found, and saves its spot with its full name", async () => {
    renderList();
    typePlace("Berta", "birthplace", "Lin");
    const found = await screen.findByRole(
      "option",
      { name: "Linz, Oberösterreich, Österreich" },
      { timeout: 2000 },
    );
    fireEvent.click(found);
    expect(updateMemberPartial).toHaveBeenCalledExactlyOnceWith("Berta", {
      birthplace: "Linz, Oberösterreich, Österreich",
    });
    expect(override).toHaveBeenCalledWith("tree-1", {
      query: "Linz, Oberösterreich, Österreich",
      ...LINZ,
    });
  });

  it("searches for other places only when asked", async () => {
    search.mockResolvedValue([
      LINZ,
      { lat: 50.5, lon: 7.2, display_name: "Linz am Rhein, Deutschland" },
    ]);
    renderList();
    typePlace("Berta", "hometown", "Linz");
    const more = await screen.findByRole(
      "option",
      { name: "Search for other places" },
      { timeout: 2000 },
    );
    expect(search).not.toHaveBeenCalled();
    fireEvent.click(more);
    fireEvent.click(
      await screen.findByRole("option", { name: "Linz am Rhein, Deutschland" }),
    );
    expect(updateMemberPartial).toHaveBeenCalledWith("Berta", {
      hometown: "Linz am Rhein, Deutschland",
    });
  });

  it("offers places already in use, reached with the arrow keys", () => {
    renderList();
    const input = typePlace("Anna", "birthplace", "we");
    expect(screen.getByRole("option", { name: "Wels" })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(updateMemberPartial).toHaveBeenCalledWith("Anna", {
      birthplace: "Wels",
    });
  });

  it("leaves the map alone where it is hidden", () => {
    renderList({ role: "editor", restrictions: ["events"] });
    const input = typePlace("Anna", "birthplace", "we");
    expect(screen.queryByText("Search for other places")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(updateMemberPartial).toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
  });
});

describe("Changing a portrait in the list", () => {
  const openPortrait = (person: string) =>
    fireEvent.doubleClick(
      cell(person, "name").querySelector('[data-field="photo"]')!,
    );
  const fileInput = () =>
    document.querySelector<HTMLInputElement>('input[type="file"]')!;

  it("uploads, crops and saves a photo", async () => {
    renderList();
    openPortrait("Anna");
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Upload a photo" }),
    );
    expect(
      screen.queryByRole("menuitem", { name: "Choose from gallery" }),
    ).toBeNull();
    fireEvent.change(fileInput(), {
      target: { files: [new File(["x"], "a.png", { type: "image/png" })] },
    });
    fireEvent.click(await screen.findByRole("button", { name: "select area" }));
    fireEvent.click(screen.getByRole("button", { name: /^crop/i }));
    expect(updateMemberPartial).toHaveBeenCalledWith("Anna", {
      imageData: "data:image/jpeg;base64,cropped",
    });
    await waitFor(() => expect(fileInput()).toBeNull());
  });

  it("closes again when no file is chosen", async () => {
    renderList();
    openPortrait("Anna");
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Upload a photo" }),
    );
    expect(fileInput()).not.toBeNull();
    fireEvent(fileInput(), new Event("cancel"));
    await waitFor(() => expect(fileInput()).toBeNull());
    expect(updateMemberPartial).not.toHaveBeenCalled();
  });

  it("offers the person's photos from the gallery", async () => {
    useGalleryStore.setState({
      galleryImages: [
        { id: "p1", title: "Wedding", linkedMemberIds: ["Anna"] } as never,
      ],
    });
    renderList();
    openPortrait("Anna");
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Choose from gallery" }),
    );
    expect(
      await screen.findByRole("button", { name: "Wedding" }),
    ).toBeInTheDocument();
  });

  it("is not offered without access to photos", () => {
    renderList({ role: "editor", restrictions: ["gallery"] });
    expect(document.querySelector('[data-field="photo"]')).toBeNull();
  });
});
