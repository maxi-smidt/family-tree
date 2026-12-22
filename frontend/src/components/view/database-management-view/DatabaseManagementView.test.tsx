import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { Workspace } from "@/types/workspace";
import { HiddenAreasNote } from "@/components/shared/HiddenAreasNote";
import { DatabaseManagementView } from "./DatabaseManagementView";

const exportGedcom = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useWorkspaceManager", async (original) => ({
  ...(await original<typeof import("@/hooks/useWorkspaceManager")>()),
  useWorkspaceManager: () => ({ exportGedcom }),
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
  },
}));

const openRowMenu = () => {
  fireEvent.pointerDown(screen.getByRole("button", { name: "More actions" }), {
    button: 0,
  });
};

const setTrees = (workspaces: Workspace[]) => {
  useWorkspaceStore.setState({
    workspaces,
    selectedTree: undefined,
    renameTree: vi.fn(),
  });
};

describe("DatabaseManagementView rename", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hides Rename for a viewer-shared tree", () => {
    setTrees([{ id: "tree-1", name: "Viewer Workspace", role: "viewer" }]);

    render(<DatabaseManagementView />);
    openRowMenu();

    expect(
      screen.queryByRole("menuitem", { name: "Rename" }),
    ).not.toBeInTheDocument();
  });

  it("hides Rename for someone without edit access to the whole tree", () => {
    // An editor of single sections, or one whose Tree area is at View.
    setTrees([
      {
        id: "tree-1",
        name: "Section Workspace",
        role: "editor",
        can_create_sections: false,
      },
    ]);

    render(<DatabaseManagementView />);
    openRowMenu();

    expect(
      screen.getByRole("menuitem", { name: "Duplicate" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Rename" }),
    ).not.toBeInTheDocument();
  });

  it("offers Rename for an editor-shared tree", () => {
    setTrees([
      {
        id: "tree-1",
        name: "Editor Workspace",
        role: "editor",
        can_create_sections: true,
      },
    ]);

    render(<DatabaseManagementView />);
    openRowMenu();

    expect(
      screen.getByRole("menuitem", { name: "Rename" }),
    ).toBeInTheDocument();
  });

  it("renames an owned tree and shows a success toast", async () => {
    const renameTree = vi.fn().mockResolvedValue(undefined);
    setTrees([{ id: "tree-1", name: "My Workspace", role: "owner" }]);
    useWorkspaceStore.setState({ renameTree });

    render(<DatabaseManagementView />);
    openRowMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));

    const input = screen.getByDisplayValue("My Workspace");
    fireEvent.change(input, { target: { value: "Renamed Workspace" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(renameTree).toHaveBeenCalledWith(
        expect.objectContaining({ id: "tree-1" }),
        "Renamed Workspace",
      );
    });
    expect(toast.success).toHaveBeenCalled();
    expect(
      screen.queryByDisplayValue("Renamed Workspace"),
    ).not.toBeInTheDocument();
  });

  it("shows an error toast and keeps editing when a rename is rejected", async () => {
    const renameTree = vi.fn().mockRejectedValue(new Error("forbidden"));
    setTrees([{ id: "tree-1", name: "My Workspace", role: "owner" }]);
    useWorkspaceStore.setState({ renameTree });

    render(<DatabaseManagementView />);
    openRowMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));

    const input = screen.getByDisplayValue("My Workspace");
    fireEvent.change(input, { target: { value: "Renamed Workspace" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Could not rename the workspace.",
      );
    });
    // The row stays in edit mode with the attempted name so the user can retry.
    expect(screen.getByDisplayValue("Renamed Workspace")).toBeInTheDocument();
  });
});

describe("DatabaseManagementView hidden areas", () => {
  const NOTE = "Areas of “Shared” you can't see are left out: Stories, Health.";
  const shared: Workspace = {
    id: "tree-1",
    name: "Shared",
    role: "editor",
    restrictions: ["diseases", "stories"],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    exportGedcom.mockResolvedValue(undefined);
  });

  it.each(["Duplicate", "Export workspace"])(
    "names them in the %s dialog",
    (action) => {
      setTrees([shared]);
      render(<DatabaseManagementView />);
      openRowMenu();
      fireEvent.click(screen.getByRole("menuitem", { name: action }));
      expect(
        within(screen.getByRole("dialog")).getByText(NOTE),
      ).toBeInTheDocument();
    },
  );

  it("names them after a GEDCOM export, which has no dialog", async () => {
    setTrees([shared]);
    render(<DatabaseManagementView />);
    openRowMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /GEDCOM/ }));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(NOTE));
    expect(exportGedcom).toHaveBeenCalledWith(shared);
  });

  it("says nothing to someone who sees every area", async () => {
    setTrees([{ ...shared, restrictions: [] }]);
    render(<DatabaseManagementView />);
    openRowMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /GEDCOM/ }));
    await waitFor(() => expect(exportGedcom).toHaveBeenCalled());
    expect(toast.info).not.toHaveBeenCalled();
    openRowMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("names them per source tree in the merge dialog", () => {
    render(
      <HiddenAreasNote
        trees={[shared, { ...shared, id: "tree-2", restrictions: [] }, null]}
      />,
    );
    expect(screen.getByRole("note")).toHaveTextContent(NOTE);
  });
});
