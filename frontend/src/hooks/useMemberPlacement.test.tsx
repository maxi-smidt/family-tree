import { fireEvent, render, screen } from "@testing-library/react";
import type { Node, ReactFlowInstance } from "@xyflow/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_HEIGHT, NODE_WIDTH } from "@/constants";
import { createMember, type Member } from "@/types/member";
import { useMemberPlacement } from "./useMemberPlacement";

const LEA: Member = { ...createMember({ x: 100, y: 200 }), id: "lea" };
const rfInstance = {
  screenToFlowPosition: (point: { x: number; y: number }) => point,
} as unknown as ReactFlowInstance;

const onFinish = vi.fn();
const onGone = vi.fn();

function Canvas({
  members = [LEA],
  hidden = [],
}: {
  members?: Member[];
  hidden?: string[];
}) {
  const [nodes, setNodes] = useState<Node[]>([
    { id: "lea", position: LEA.position, data: {} },
  ]);
  const handlers = useMemberPlacement({
    memberId: "lea",
    members,
    hiddenNodeIds: new Set(hidden),
    rfInstance,
    setNodes,
    onFinish,
    onGone,
  });
  return (
    <div {...handlers}>
      <div className="react-flow__pane" data-testid="pane">
        {nodes[0].position.x},{nodes[0].position.y}
      </div>
      <button>Zoom in</button>
    </div>
  );
}

/** Pointer coordinates that centre the card on the grid spot `x`, `y`. */
const over = (x: number, y: number) => ({
  clientX: x + NODE_WIDTH / 2,
  clientY: y + NODE_HEIGHT / 2,
});

describe("useMemberPlacement", () => {
  beforeEach(() => vi.clearAllMocks());

  it("places the card where the canvas is clicked", () => {
    render(<Canvas />);

    fireEvent.click(screen.getByTestId("pane"), over(500, 400));

    expect(screen.getByTestId("pane")).toHaveTextContent("500,400");
    expect(onFinish).toHaveBeenCalledWith({ x: 500, y: 400 });
  });

  it("leaves the toolbar usable", () => {
    render(<Canvas />);

    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));

    expect(onFinish).not.toHaveBeenCalled();
  });

  it("goes back to the suggested spot on Escape", () => {
    render(<Canvas />);
    fireEvent.click(screen.getByTestId("pane"), over(500, 400));
    onFinish.mockClear();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(screen.getByTestId("pane")).toHaveTextContent("100,200");
    expect(onFinish).toHaveBeenCalledWith();
  });

  it("ends when the person is gone or in a collapsed branch", () => {
    const { rerender } = render(<Canvas members={[]} />);
    expect(onGone).toHaveBeenCalled();
    expect(onFinish).not.toHaveBeenCalled();

    rerender(<Canvas hidden={["lea"]} />);
    expect(onFinish).toHaveBeenCalledWith();
  });
});
