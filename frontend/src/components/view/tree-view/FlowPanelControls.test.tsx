import { fireEvent, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useFamilyTreeSettings } from "@/hooks/useFamilyTreeSettings";
import { useMemberStore } from "@/hooks/useMemberStore";
import { renderWithProviders } from "@/test/utils";
import { createMember } from "@/types/member";
import { FlowPanelControls } from "./FlowPanelControls";

const renderControls = (props = {}) =>
  renderWithProviders(
    <ReactFlowProvider>
      <FlowPanelControls {...props} />
    </ReactFlowProvider>,
  );

const selectMultiple = () =>
  screen.getByRole("button", { name: "Select multiple" });

describe("FlowPanelControls: select multiple", () => {
  beforeEach(() => {
    useFamilyTreeSettings.setState({ isLockedScreen: false });
    useMemberStore.setState({ members: [createMember({ x: 0, y: 0 })] });
  });

  it("switches the mode on and shows that it is on", () => {
    const onToggleSelectionMode = vi.fn();
    const { unmount } = renderControls({ onToggleSelectionMode });
    expect(selectMultiple()).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(selectMultiple());
    expect(onToggleSelectionMode).toHaveBeenCalledOnce();
    unmount();

    renderControls({ onToggleSelectionMode, isSelectionMode: true });
    expect(selectMultiple()).toHaveAttribute("aria-pressed", "true");
  });

  it("is off limits on a locked or empty canvas", () => {
    useFamilyTreeSettings.setState({ isLockedScreen: true });
    const { unmount } = renderControls();
    expect(selectMultiple()).toBeDisabled();
    unmount();

    useFamilyTreeSettings.setState({ isLockedScreen: false });
    useMemberStore.setState({ members: [] });
    renderControls();
    expect(selectMultiple()).toBeDisabled();
  });

  it("is not there for people who can't edit", () => {
    renderControls({ navigationOnly: true });
    expect(
      screen.queryByRole("button", { name: "Select multiple" }),
    ).not.toBeInTheDocument();
  });
});
