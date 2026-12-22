import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CreateDatabaseDialog } from "./CreateDatabaseDialog";

describe("CreateDatabaseDialog", () => {
  it("cancels from the Cancel button", () => {
    const onCancel = vi.fn();

    render(
      <CreateDatabaseDialog isOpen onConfirm={vi.fn()} onCancel={onCancel} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
