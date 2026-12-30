import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  createEvent,
  fireEvent,
  renderWithProviders,
  screen,
  waitFor,
} from "@/test/utils";
import { makeMember } from "@/test/family";
import { useListSettings } from "@/hooks/useListSettings";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useSectionStore } from "@/hooks/useSectionStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { openMember } from "@/utils/openMember";
import { ListView } from "./ListView";

vi.mock("@/utils/openMember", () => ({ openMember: vi.fn() }));

const PEOPLE = [
  makeMember("Anna", { birth: "1850", birthplace: "Linz" }),
  makeMember("Berta", { birth: "1880", birthplace: 'Wels\t"Stadt"' }),
  makeMember("Carl", { birth: "1910-05-02", birthplace: "Graz" }),
];

const updateMemberPartial = vi.fn().mockResolvedValue(undefined);

const cell = (person: string, column: string) =>
  document.querySelector<HTMLElement>(
    `[data-row="${person}"][data-column="${column}"]`,
  )!;

const selected = () =>
  [...document.querySelectorAll<HTMLElement>('[aria-selected="true"]')].map(
    ({ dataset }) => `${dataset.row} ${dataset.column}`,
  );

function press(element: HTMLElement, modifiers = {}) {
  fireEvent.mouseDown(element, modifiers);
  element.focus();
  fireEvent.mouseUp(element, modifiers);
  fireEvent.click(element, modifiers);
}

const key = (name: string, modifiers = {}) =>
  fireEvent.keyDown(document.activeElement!, { key: name, ...modifiers });

function copied(element: HTMLElement) {
  const setData = vi.fn();
  const event = createEvent.copy(element, { clipboardData: { setData } });
  fireEvent(element, event);
  return setData.mock.calls[0]?.[1] as string | undefined;
}

const editInTable = () =>
  fireEvent.click(screen.getByRole("button", { name: "Edit in table" }));

describe("Selecting cells in the people list", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useListSettings.setState(useListSettings.getInitialState(), true);
    useSectionStore.setState({ sections: [], initialized: true });
    useWorkspaceStore.setState({
      selectedTree: { id: "tree-1", name: "Test", role: "owner" } as never,
      isReady: true,
    });
    useMemberStore.setState({
      members: PEOPLE,
      loadFailed: false,
      updateMemberPartial,
    });
    renderWithProviders(<ListView />);
  });

  it("selects a block by dragging and copies it as a spreadsheet does", () => {
    fireEvent.mouseDown(cell("Anna", "birth"));
    fireEvent.mouseEnter(cell("Berta", "birthplace"));
    fireEvent.mouseUp(document);
    // No longer dragging.
    fireEvent.mouseEnter(cell("Carl", "birthplace"));
    expect(selected()).toHaveLength(6);
    expect(copied(cell("Anna", "birth"))).toBe(
      '1850\t\tLinz\n1880\t\t"Wels\t""Stadt"""',
    );
    expect(screen.getByRole("grid")).toHaveAttribute(
      "aria-multiselectable",
      "true",
    );
  });

  it("stretches the block with shift and adds cells with Ctrl", () => {
    press(cell("Anna", "birth"));
    press(cell("Carl", "birth"), { shiftKey: true });
    press(cell("Anna", "birthplace"), { ctrlKey: true });
    expect(selected()).toEqual([
      "Anna birth",
      "Anna birthplace",
      "Berta birth",
      "Carl birth",
    ]);
    // The gaps stay empty, so that columns still line up.
    expect(copied(cell("Anna", "birth"))).toBe(
      "1850\tLinz\n1880\t\n1910-05-02\t",
    );
  });

  it("moves with the arrow keys, and stops at the edges", () => {
    press(cell("Anna", "name"));
    key("ArrowUp");
    key("ArrowLeft");
    expect(selected()).toEqual(["Anna name"]);
    key("ArrowDown");
    key("ArrowRight");
    expect(selected()).toEqual(["Berta lifespan"]);
    expect(cell("Berta", "lifespan")).toHaveFocus();
    key("ArrowDown", { shiftKey: true });
    key("ArrowRight", { shiftKey: true });
    expect(selected()).toHaveLength(4);
    key("a", { ctrlKey: true });
    expect(selected()).toHaveLength(18);
    key("Escape");
    expect(selected()).toEqual([]);
  });

  it("skips group headers", () => {
    act(() => {
      useListSettings.setState({ groupBy: "birthplace" });
    });
    press(cell("Carl", "birth"));
    key("ArrowDown");
    expect(selected()).toEqual(["Anna birth"]);
    key("ArrowUp", { shiftKey: true });
    expect(copied(cell("Anna", "birth"))).toBe("1910-05-02\n1850");
  });

  it("drops the block when the order changes", () => {
    press(cell("Anna", "birth"));
    press(cell("Berta", "birth"), { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(selected()).toEqual([]);
  });

  it("opens a person by name, but not while adding to the selection", () => {
    const name = screen.getByRole("button", { name: "Berta Hofer" });
    press(cell("Anna", "name"));
    press(name, { shiftKey: true });
    expect(selected()).toHaveLength(2);
    expect(openMember).not.toHaveBeenCalled();
    press(name);
    expect(openMember).toHaveBeenCalledWith("Berta");
  });

  it("only edits while editing is on, and only on a double-click", async () => {
    fireEvent.doubleClick(cell("Anna", "birthplace"));
    expect(screen.queryByDisplayValue("Linz")).toBeNull();

    editInTable();
    press(cell("Anna", "birthplace"));
    expect(screen.queryByDisplayValue("Linz")).toBeNull();

    fireEvent.doubleClick(cell("Anna", "birthplace"));
    const input = screen.getByDisplayValue("Linz");
    fireEvent.change(input, { target: { value: "Enns" } });
    // The keys belong to the text now.
    fireEvent.keyDown(input, { key: "ArrowLeft" });
    expect(selected()).toEqual(["Anna birthplace"]);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(updateMemberPartial).toHaveBeenCalledWith("Anna", {
      birthplace: "Enns",
    });
    await waitFor(() => expect(cell("Anna", "birthplace")).toHaveFocus());
  });

  it("edits the part of the name that was double-clicked", () => {
    editInTable();
    fireEvent.doubleClick(
      cell("Berta", "name").querySelector('[data-field="lastName"]')!,
    );
    expect(screen.getByDisplayValue("Hofer")).toHaveFocus();
    // The rest of the cell stays as it was.
    expect(cell("Berta", "name")).toHaveTextContent("Berta");
  });

  it("edits from the keyboard: Enter opens, Tab saves and moves on", () => {
    editInTable();
    press(cell("Carl", "birthplace"));
    key("Enter");
    const input = screen.getByDisplayValue("Graz");
    fireEvent.change(input, { target: { value: "Wien" } });
    fireEvent.keyDown(input, { key: "Tab" });
    expect(updateMemberPartial).toHaveBeenCalledExactlyOnceWith("Carl", {
      birthplace: "Wien",
    });
    expect(cell("Carl", "hometown")).toHaveFocus();
  });

  it("keeps editing when the cell is clicked beside the text", () => {
    editInTable();
    fireEvent.doubleClick(cell("Anna", "birthplace"));
    // Not prevented, the browser would move the focus and close the input.
    expect(fireEvent.mouseDown(cell("Anna", "birthplace"))).toBe(false);
    expect(fireEvent.mouseDown(screen.getByDisplayValue("Linz"))).toBe(true);
  });

  it("does not edit what the list works out itself", () => {
    editInTable();
    fireEvent.doubleClick(cell("Anna", "lifespan"));
    expect(cell("Anna", "lifespan").querySelector("input")).toBeNull();
  });
});
