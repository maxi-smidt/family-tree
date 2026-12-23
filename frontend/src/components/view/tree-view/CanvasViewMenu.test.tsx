import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useFamilyTreeSettings } from "@/hooks/useFamilyTreeSettings";
import { useMemberStore } from "@/hooks/useMemberStore";
import { CanvasViewMenu } from "./CanvasViewMenu";

vi.mock("@/hooks/useTreeExport", () => ({
  useTreeExport: () => ({ exportImage: vi.fn(), isExporting: false }),
}));

const openMenu = () =>
  fireEvent.pointerDown(screen.getByRole("button", { name: "View" }), {
    button: 0,
    ctrlKey: false,
  });

describe("CanvasViewMenu", () => {
  beforeEach(() => {
    useFamilyTreeSettings.setState({
      isLockedScreen: false,
      showMinimap: false,
    });
    useMemberStore.setState({
      members: [],
      isLayouting: false,
      windowed: false,
    });
  });

  it("asks for confirmation before arranging the tree", () => {
    const onRearrange = vi.fn();
    render(<CanvasViewMenu onRearrange={onRearrange} />);
    openMenu();
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Arrange the tree…" }),
    );
    expect(onRearrange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Arrange" }));
    expect(onRearrange).toHaveBeenCalledOnce();
  });

  it("stays open while switching what the tree shows", () => {
    render(<CanvasViewMenu />);
    openMenu();
    const minimap = screen.getByRole("menuitemcheckbox", { name: "Minimap" });
    expect(minimap).toHaveAttribute("aria-checked", "false");
    fireEvent.click(minimap);
    expect(useFamilyTreeSettings.getState().showMinimap).toBe(true);
    expect(minimap).toHaveAttribute("aria-checked", "true");
  });

  it("leaves out everything that needs edit rights for viewers", () => {
    render(<CanvasViewMenu readOnly />);
    openMenu();
    expect(
      screen.getByRole("menuitemcheckbox", { name: "Minimap" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(1);
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Export tree as image"]);
  });
});
