import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEventStore } from "@/hooks/useEventStore";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useNavigationStore } from "@/hooks/useNavigationStore";
import { useVisualizationStore } from "@/hooks/useVisualizationStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { FAMILY, FAMILY_EVENTS, makeMember } from "@/test/family";
import * as galaxyLayout from "./galaxyLayout";
import { VisualizationsView } from "./VisualizationsView";

const open = (chart: string) =>
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: "Visualization" })).getByRole(
      "radio",
      { name: chart },
    ),
  );
const selection = () => screen.getByRole("region", { name: "Selected person" });

describe("VisualizationsView", () => {
  beforeEach(() => {
    localStorage.clear();
    useWorkspaceStore.setState({
      selectedTree: { id: "family", name: "Family", role: "owner" },
    });
    useMemberSheetStore.setState({ openSheets: {} });
    useMemberStore.setState({ members: FAMILY, pendingLocateMemberId: null });
    useEventStore.setState({ events: FAMILY_EVENTS, initialized: true });
    useNavigationStore.setState({ pendingView: null });
    useVisualizationStore.setState({ chart: "fan", focusId: null });
  });

  it("starts with the fan of the youngest person with most ancestors", () => {
    render(<VisualizationsView />);
    const fan = screen.getByRole("group", { name: "Fan chart" });
    expect(
      within(fan).getByRole("button", { name: /Karl Hofer/ }),
    ).toBeVisible();
    expect(screen.getByText(/6 of 14 possible ancestors of Mia/)).toBeVisible();
  });

  it("switches charts and remembers the last one", () => {
    render(<VisualizationsView />);
    for (const [chip, title] of [
      ["Family river", "Family river"],
      ["One life", "Mia's life, and who was in it"],
      ["Surnames", "Surname streams"],
      ["Galaxy", "Relationship galaxy"],
      ["Generations", "Generations compared"],
    ]) {
      open(chip);
      expect(screen.getByRole("figure", { name: title })).toBeVisible();
      expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    }
    expect(localStorage.getItem("ft_visualization_chart")).toBe("generations");
  });

  it("keeps the surname instructions available without a visible header", () => {
    render(<VisualizationsView />);
    open("Surnames");
    const figure = screen.getByRole("figure", { name: "Surname streams" });
    expect(figure).toHaveAccessibleDescription(/^Follow birth surnames/);
    expect(within(figure).queryByText("Surname streams")).toBeNull();
    expect(within(figure).queryByText(/^Follow birth surnames/)).toBeNull();
  });

  it("can page through a dense river with names and return to the overview", () => {
    useMemberStore.setState({
      members: Array.from({ length: 42 }, (_, i) =>
        makeMember("Person " + i, { birth: String(1900 + i) }),
      ),
    });
    useVisualizationStore.setState({ focusId: "Person 0" });
    render(<VisualizationsView />);
    open("Family river");
    fireEvent.click(screen.getByRole("radio", { name: "Everyone" }));
    const names = screen.getByRole("switch", { name: "Names" });
    fireEvent.click(names);
    const river = within(screen.getByRole("group", { name: "Family river" }));
    expect(river.getByText("Person 0 Hofer")).toBeVisible();
    const next = screen.getByRole("button", { name: "Next page" });
    fireEvent.click(next);
    expect(river.queryByText("Person 0 Hofer")).toBeNull();
    fireEvent.click(next);
    expect(river.getByText("Person 41 Hofer")).toBeVisible();
    expect(next).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(next).toBeEnabled();
    fireEvent.click(names);
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
  });

  it("ignores quick passes and keeps the Galaxy preview through a short gap", () => {
    vi.useFakeTimers();
    const layout = vi.spyOn(galaxyLayout, "settleGalaxy");
    try {
      render(<VisualizationsView />);
      open("Galaxy");
      const canvas = screen.getByRole("img", { name: /Relationship galaxy/ });
      const { x, y } = layout.mock.calls[0][0].stars[0];
      const hover = () =>
        fireEvent.pointerMove(canvas, { clientX: x, clientY: y });
      const moveAway = () =>
        fireEvent.pointerMove(canvas, { clientX: 0, clientY: 0 });
      const wait = (ms: number) =>
        act(() => {
          vi.advanceTimersByTime(ms);
        });
      hover();
      wait(20);
      moveAway();
      wait(180);
      expect(screen.queryByRole("tooltip")).toBeNull();
      hover();
      wait(100);
      const preview = screen.getByRole("tooltip");
      moveAway();
      wait(35);
      hover();
      wait(150);
      expect(screen.getByRole("tooltip")).toBe(preview);
      fireEvent.pointerLeave(canvas);
      expect(screen.queryByRole("tooltip")).toBeNull();
    } finally {
      layout.mockRestore();
      vi.useRealTimers();
    }
  });

  it("puts a selected person into the centre", () => {
    render(<VisualizationsView />);
    fireEvent.click(screen.getByRole("button", { name: /Karl Hofer/ }));
    expect(selection()).toHaveTextContent("Karl Hofer");

    fireEvent.click(
      within(selection()).getByRole("button", { name: "Focus here" }),
    );
    expect(useVisualizationStore.getState().focusId).toBe("Karl");
    expect(screen.getByText(/possible ancestors of Karl/)).toBeVisible();
    // Karl is in the centre now, so there is nothing left to offer.
    expect(
      within(selection()).queryByRole("button", { name: "Focus here" }),
    ).toBeNull();
  });

  it("opens a selected person's details and place in the tree", () => {
    render(<VisualizationsView />);
    const karl = screen.getByRole("button", { name: /Karl Hofer/ });
    fireEvent.keyDown(karl, { key: "Enter" });
    fireEvent.click(
      within(selection()).getByRole("button", { name: "Details" }),
    );
    expect(useMemberSheetStore.getState().openSheets["family"]?.memberId).toBe(
      "Karl",
    );
    expect(useNavigationStore.getState().pendingView).toBeNull();
    expect(screen.getByRole("figure", { name: "Fan chart" })).toBeVisible();
    act(() => useMemberSheetStore.getState().clearOpenSheet("family"));

    fireEvent.click(
      within(selection()).getByRole("button", { name: "Show in tree" }),
    );
    expect(useMemberStore.getState().pendingLocateMemberId).toBe("Karl");
    expect(useNavigationStore.getState().pendingView).toBe("tree-view");
  });

  it("falls back when the focus person is gone", () => {
    useVisualizationStore.setState({ focusId: "someone-deleted" });
    render(<VisualizationsView />);
    expect(screen.getByText(/possible ancestors of Mia/)).toBeVisible();
  });

  it("says what is needed while there are no people", () => {
    useMemberStore.setState({ members: [] });
    render(<VisualizationsView />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByText("Nothing to draw yet")).toBeVisible();
  });

  it("zooms the fan, keeps the selection and fits back to the panel", () => {
    render(<VisualizationsView />);
    const fan = screen.getByRole("group", { name: "Fan chart" });
    const height = Number(fan.getAttribute("height"));
    fireEvent.click(within(fan).getByRole("button", { name: /Karl Hofer/ }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(Number(fan.getAttribute("height"))).toBeGreaterThan(height);
    expect(selection()).toHaveTextContent("Karl Hofer");
    fireEvent.click(screen.getByRole("button", { name: "Fit fan to view" }));
    expect(Number(fan.getAttribute("height"))).toBe(height);
  });

  it("lets a picked surname override a person from another chart", () => {
    render(<VisualizationsView />);
    fireEvent.click(screen.getByRole("button", { name: /Karl Hofer/ }));
    open("Surnames");
    const chart = within(
      screen.getByRole("group", { name: "Surname streams" }),
    );
    expect(chart.getByRole("button", { name: "Hofer" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(chart.getByRole("button", { name: "Leitner" }));
    expect(chart.getByRole("button", { name: "Leitner" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.queryByRole("region", { name: "Selected person" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Yearly counts" }));
    const cursor = screen.getByRole("slider", { name: "Year" });
    fireEvent.keyDown(cursor, { key: "Home" });
    expect(cursor).toHaveAttribute("aria-valuetext", "1900, 1 alive");
    fireEvent.keyDown(cursor, { key: "ArrowRight" });
    expect(cursor).toHaveAttribute("aria-valuenow", "1901");
  });

  it("handles a single year and missing dates", () => {
    useMemberStore.setState({
      members: [makeMember("Mia", { birth: String(new Date().getFullYear()) })],
    });
    const { unmount } = render(<VisualizationsView />);
    open("Surnames");
    expect(screen.getByText("1 alive")).toBeVisible();
    unmount();
    useMemberStore.setState({ members: [makeMember("Jan")] });
    render(<VisualizationsView />);
    expect(screen.getByText(/Add a birth year and surname/)).toBeVisible();
    open("Family river");
    expect(screen.getByText(/Add birth years/)).toBeVisible();
  });

  it("keeps year and age together while scrubbing a whole life", () => {
    render(<VisualizationsView />);
    open("One life");
    expect(screen.getByRole("radio", { name: "Whole life" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const slider = screen.getByRole("slider", { name: "Year" });
    fireEvent.change(slider, { target: { value: "1990.5" } });
    expect(slider).toHaveAttribute("aria-valuetext", "1990, Age 20");
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(slider).toHaveAttribute("aria-valuetext", "1989, Age 19");
  });
});
