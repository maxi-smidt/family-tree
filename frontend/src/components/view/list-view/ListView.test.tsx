import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, renderWithProviders, screen, within } from "@/test/utils";
import { FAMILY, makeMember } from "@/test/family";
import { useListSettings } from "@/hooks/useListSettings";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useSectionStore } from "@/hooks/useSectionStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { downloadCsv } from "@/utils/csvUtils";
import type { Member } from "@/types/member";
import { ListView } from "./ListView";

vi.mock("@/utils/csvUtils", async (original) => ({
  ...(await original<typeof import("@/utils/csvUtils")>()),
  downloadCsv: vi.fn(),
}));

const PEOPLE = [
  makeMember("Anna", { birth: "1850", birthplace: "Linz" }),
  makeMember("Berta", {
    birth: "1880",
    lastName: "Gruber",
    birthplace: "Wels",
  }),
  makeMember("Carl", { birth: "1910-05-02", birthplace: "Linz" }),
  makeMember("Dora", { lastName: "Gruber" }),
];

function renderList(members: Member[] = PEOPLE, role = "owner") {
  useWorkspaceStore.setState({
    selectedTree: { id: "tree-1", name: "Test", role } as never,
    isReady: true,
  });
  useMemberStore.setState({ members, loadFailed: false });
  renderWithProviders(<ListView />);
}

const table = () => within(screen.getByRole("table"));

/** First names (test ids) and group headers, top to bottom. */
const shown = () =>
  table()
    .getAllByRole("row")
    .slice(1)
    .map((row) => {
      const buttons = within(row).getAllByRole("button");
      return buttons[0].textContent?.replace(/ (Hofer|Gruber)$/, "");
    });

const sortBy = (name: string, shiftKey = false) =>
  fireEvent.click(
    within(
      table().getByRole("columnheader", { name: new RegExp(`^${name}`) }),
    ).getByRole("button"),
    { shiftKey },
  );

const tick = (name: string, shiftKey = false) =>
  fireEvent.click(screen.getByRole("checkbox", { name }), { shiftKey });

describe("ListView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useListSettings.setState(useListSettings.getInitialState(), true);
    useSectionStore.setState({ sections: [], initialized: true });
  });

  it("sorts by name, and flips the direction on a second click", () => {
    renderList();
    expect(shown()).toEqual(["Berta", "Dora", "Anna", "Carl"]);
    sortBy("Name");
    expect(shown()).toEqual(["Carl", "Anna", "Dora", "Berta"]);
  });

  it("keeps people without a value last in both directions", () => {
    renderList();
    sortBy("Born");
    expect(shown()).toEqual(["Anna", "Berta", "Carl", "Dora"]);
    sortBy("Born");
    expect(shown()).toEqual(["Carl", "Berta", "Anna", "Dora"]);
  });

  it("adds a second sort column with shift-click", () => {
    renderList();
    sortBy("Birthplace");
    sortBy("Born", true);
    sortBy("Born", true);
    expect(shown()).toEqual(["Carl", "Anna", "Berta", "Dora"]);
  });

  it("finds people by first and last name together", () => {
    renderList();
    fireEvent.change(screen.getByPlaceholderText("Search people…"), {
      target: { value: "hofer an" },
    });
    expect(shown()).toEqual(["Anna"]);
  });

  it("filters by birth year and birthplace", () => {
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.change(screen.getByLabelText("Born from year"), {
      target: { value: "1850" },
    });
    fireEvent.change(screen.getByLabelText("Born up to year"), {
      target: { value: "1900" },
    });
    expect(useMemberStore.getState().members).toHaveLength(4);
    const names = () =>
      within(screen.getByRole("table", { hidden: true }))
        .getAllByRole("checkbox", { hidden: true, name: /^Select [A-Z]/ })
        .map((box) => box.getAttribute("aria-label"));
    expect(names()).toEqual(["Select Berta Gruber", "Select Anna Hofer"]);
    fireEvent.change(screen.getByLabelText("Birthplace"), {
      target: { value: "lin" },
    });
    expect(names()).toEqual(["Select Anna Hofer"]);
  });

  it("groups by last name, with counts, and closes a group", () => {
    useListSettings.setState({ groupBy: "lastName" });
    renderList();
    const gruber = "Gruber2 people · born 1880";
    const hofer = "Hofer2 people · born 1850–1910";
    expect(shown()).toEqual([gruber, "Berta", "Dora", hofer, "Anna", "Carl"]);

    fireEvent.click(table().getByRole("button", { name: /^Gruber/ }));
    expect(shown()).toEqual([gruber, hofer, "Anna", "Carl"]);
    expect(screen.getByText("Showing groups 1–2 of 2")).toBeInTheDocument();
  });

  it("sorts within groups and keeps the groups in order", () => {
    useListSettings.setState({ groupBy: "lastName" });
    renderList();
    sortBy("Born");
    sortBy("Born");
    expect(shown().filter((name) => !name?.includes("people"))).toEqual([
      "Berta",
      "Dora",
      "Carl",
      "Anna",
    ]);
  });

  it("groups by generation, oldest first and unconnected people last", () => {
    useListSettings.setState({ groupBy: "generation" });
    renderList(FAMILY);
    const groups = table()
      .getAllByRole("button", { expanded: true })
      .map((button) => button.textContent);
    expect(groups[0]).toMatch(/^Generation 1/);
    expect(groups[1]).toMatch(/^Generation 2/);
    expect(groups[2]).toMatch(/^Generation 3/);
  });

  it("selects a range with shift and exports only those people", () => {
    renderList();
    tick("Select Dora Gruber");
    tick("Select Carl Hofer", true);
    const bar = within(
      screen.getByRole("toolbar", { name: "Selected people" }),
    );
    expect(bar.getByText("3 selected")).toBeInTheDocument();

    fireEvent.click(bar.getByRole("button", { name: "Export CSV" }));
    const csv = vi.mocked(downloadCsv).mock.calls[0][1];
    expect(csv).toContain("Dora");
    expect(csv).toContain("Anna");
    expect(csv).toContain("Carl");
    expect(csv).not.toContain("Berta");
  });

  it("selects a whole group, also while it is closed", () => {
    useListSettings.setState({ groupBy: "lastName" });
    renderList();
    fireEvent.click(table().getByRole("button", { name: /^Gruber/ }));
    fireEvent.click(
      table().getAllByRole("checkbox", {
        name: "Select everyone in this group",
      })[0],
    );
    expect(screen.getByText("2 selected")).toBeInTheDocument();
  });

  it("removes the selected people after confirming", () => {
    const removeMember = vi.fn();
    useMemberStore.setState({ removeMember });
    renderList();
    tick("Select Anna Hofer");
    tick("Select Berta Gruber");
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(removeMember).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: /delete/i,
      }),
    );
    expect(removeMember.mock.calls.flat().sort()).toEqual(["Anna", "Berta"]);
  });

  it("offers a viewer the export only", () => {
    renderList(PEOPLE, "viewer");
    tick("Select Anna Hofer");
    const bar = within(
      screen.getByRole("toolbar", { name: "Selected people" }),
    );
    expect(bar.getByRole("button", { name: "Export CSV" })).toBeEnabled();
    expect(bar.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(bar.queryByRole("button", { name: "Add to section" })).toBeNull();
  });

  it("goes back to the last page when the current one empties", () => {
    useListSettings.setState({ pageSize: 2 });
    renderList();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(shown()).toEqual(["Anna", "Carl"]);
    fireEvent.change(screen.getByPlaceholderText("Search people…"), {
      target: { value: "gruber" },
    });
    expect(shown()).toEqual(["Berta", "Dora"]);
  });
});
