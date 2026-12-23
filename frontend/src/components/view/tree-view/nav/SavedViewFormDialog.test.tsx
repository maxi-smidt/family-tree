import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useSectionStore } from "@/hooks/useSectionStore";
import { useSavedViewStore } from "@/hooks/useSavedViewStore";
import { ApiError } from "@/services/api";
import { ALL_GENERATIONS, SavedViewDB } from "@/types/savedView";
import { Member } from "@/types/member";
import { SectionDB } from "@/types/section";
import { SavedViewFormDialog } from "./SavedViewFormDialog";

const VIEW: SavedViewDB = {
  id: "v1",
  workspace_id: "tree-1",
  owner_id: "u1",
  name: "Vienna branch",
  focus_member_id: "m1",
  section_ids: ["s1"],
  ancestor_depth: 2,
  descendant_depth: 4,
  include_partners: false,
  filters: {},
  config_version: 1,
  version: 3,
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
  last_opened: null,
  positions: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  useMemberStore.setState({
    neighborhoodUp: ALL_GENERATIONS,
    neighborhoodDown: 3,
    neighborhoodPartners: true,
    members: [
      {
        id: "m1",
        firstName: "Otto",
        lastName: "Adams",
        maidenName: null,
        date: { birth: "", death: null },
      } as Member,
    ],
  });
  useSectionStore.setState({
    sections: [
      {
        id: "s1",
        workspace_id: "tree-1",
        name: "Vienna branch",
        position: 0,
        created_at: "2024-01-01T00:00:00Z",
        member_count: 4,
        can_write: true,
      } as SectionDB,
    ],
  });
});

describe("SavedViewFormDialog — create", () => {
  it("creates a view with the entered name", async () => {
    const createSavedView = vi.fn().mockResolvedValue(VIEW);
    const onOpenChange = vi.fn();
    const onSaved = vi.fn();
    useSavedViewStore.setState({ createSavedView });

    render(
      <SavedViewFormDialog
        open
        view={null}
        initialFocusMemberId="m1"
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />,
    );

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "New view" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(createSavedView).toHaveBeenCalledWith(
        expect.objectContaining({ name: "New view" }),
      ),
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSaved).toHaveBeenCalledWith(VIEW, true);
  });

  it("needs a person or sections to save a new view", () => {
    render(<SavedViewFormDialog open view={null} onOpenChange={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "New view" },
    });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("saves the branch on the canvas under its person's name", async () => {
    const createSavedView = vi.fn().mockResolvedValue(VIEW);
    useSavedViewStore.setState({ createSavedView });
    render(
      <SavedViewFormDialog
        open
        view={null}
        initialFocusMemberId="m1"
        onOpenChange={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Name")).toHaveValue("Branch of Otto Adams");
    // What to include is there to change, but out of the way.
    expect(screen.queryByLabelText("Generations up")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(createSavedView).toHaveBeenCalledWith({
        name: "Branch of Otto Adams",
        focus_member_id: "m1",
        section_ids: [],
        ancestor_depth: ALL_GENERATIONS,
        descendant_depth: 3,
        include_partners: true,
      }),
    );
  });
});

describe("SavedViewFormDialog — scope and depth", () => {
  it("saves the whole workspace with all generations up", async () => {
    const createSavedView = vi.fn().mockResolvedValue(VIEW);
    useSavedViewStore.setState({ createSavedView });

    render(
      <SavedViewFormDialog
        open
        view={null}
        initialFocusMemberId="m1"
        initialSectionIds={["s1"]}
        onOpenChange={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Everyone above" },
    });
    fireEvent.click(screen.getByRole("switch", { name: "All ancestors" }));
    expect(screen.getByLabelText("Generations up")).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: "Whole workspace" }));
    fireEvent.click(screen.getByRole("switch", { name: "All ancestors" }));
    expect(screen.getByLabelText("Generations up")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(createSavedView).toHaveBeenCalledWith(
        expect.objectContaining({
          section_ids: [],
          ancestor_depth: ALL_GENERATIONS,
          descendant_depth: 3,
        }),
      ),
    );
  });

  it("requires a section when scoped to chosen sections", () => {
    render(<SavedViewFormDialog open view={null} onOpenChange={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Branch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "What to include" }));
    fireEvent.click(screen.getByRole("radio", { name: "Chosen sections" }));
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.click(screen.getByRole("switch", { name: "Vienna branch" }));
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("opens an all-the-way view with the switch on", () => {
    render(
      <SavedViewFormDialog
        open
        view={{ ...VIEW, descendant_depth: ALL_GENERATIONS }}
        onOpenChange={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("switch", { name: "All descendants" }),
    ).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Chosen sections" }),
    ).toBeChecked();
  });
});

describe("SavedViewFormDialog — edit", () => {
  it("pre-fills the form from the view and saves with its expected_version", async () => {
    const updateSavedView = vi
      .fn()
      .mockResolvedValue({ ...VIEW, name: "Renamed" });
    const onOpenChange = vi.fn();
    useSavedViewStore.setState({ updateSavedView });

    render(
      <SavedViewFormDialog open view={VIEW} onOpenChange={onOpenChange} />,
    );

    expect(screen.getByLabelText("Name")).toHaveValue("Vienna branch");

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Renamed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(updateSavedView).toHaveBeenCalledWith(
        "v1",
        expect.objectContaining({ name: "Renamed", expected_version: 3 }),
      ),
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("shows a stale-conflict message on a 409, refreshes the list, and keeps the dialog open", async () => {
    const updateSavedView = vi
      .fn()
      .mockRejectedValue(new ApiError(409, "saved_view_changed_concurrently"));
    const refreshSavedViews = vi.fn().mockResolvedValue(undefined);
    const onOpenChange = vi.fn();
    useSavedViewStore.setState({ updateSavedView, refreshSavedViews });

    render(
      <SavedViewFormDialog open view={VIEW} onOpenChange={onOpenChange} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(
        screen.getByText(
          "This view changed elsewhere since you opened it. Close and reopen it to see the latest version before saving.",
        ),
      ).toBeInTheDocument(),
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    // So the version reflected in a later "Edit" click is current, not stale.
    expect(refreshSavedViews).toHaveBeenCalled();
  });
});
