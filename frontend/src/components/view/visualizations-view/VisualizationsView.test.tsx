import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEventStore } from "@/hooks/useEventStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useNavigationStore } from "@/hooks/useNavigationStore";
import { useVisualizationStore } from "@/hooks/useVisualizationStore";
import { FAMILY, FAMILY_EVENTS } from "@/test/family";
import { VisualizationsView } from "./VisualizationsView";

vi.mock("@/components/shared/dialog/MemberDetailDialog", () => ({
  MemberDetailDialog: ({ member }: { member: { id: string } | null }) =>
    member && <div role="dialog">Details of {member.id}</div>,
}));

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
      expect(screen.getByRole("heading", { name: title })).toBeVisible();
    }
    expect(localStorage.getItem("ft_visualization_chart")).toBe("generations");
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
    expect(screen.getByRole("dialog")).toHaveTextContent("Details of Karl");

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
});
