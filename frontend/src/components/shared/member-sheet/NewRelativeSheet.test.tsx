import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useGalleryStore } from "@/hooks/useGalleryStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { createMember, type Member } from "@/types/member";
import type { NewRelative } from "@/utils/relatives";
import { MemberSheet } from "./MemberSheet";

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

const KARL: Member = {
  ...createMember({ x: 0, y: 0 }),
  id: "karl",
  firstName: "Karl",
  lastName: "Berger",
};
const EVA: Member = {
  ...createMember({ x: 300, y: 0 }),
  id: "eva",
  firstName: "Eva",
  lastName: "Hofer",
};
const NEW: Member = { ...createMember({ x: 0, y: 200 }), lastName: "Berger" };

const onSave = vi.fn();
const onConnect = vi.fn();
const onClose = vi.fn();

function NewRelativeSheet({ initial }: { initial: NewRelative }) {
  const [relative, setRelative] = useState(initial);
  return (
    <MemberSheet
      isOpen
      onClose={onClose}
      member={NEW}
      initialEditMode
      isNewMember
      relative={relative}
      onRelativeChange={setRelative}
      onSaveNewMember={onSave}
      onConnectExisting={onConnect}
    />
  );
}

const typeFirstName = (value: string) =>
  fireEvent.change(screen.getByLabelText("First Name"), { target: { value } });

describe("adding a relative", () => {
  beforeEach(() => {
    for (const mock of [onSave, onConnect, onClose])
      mock.mockReset().mockResolvedValue(undefined);
    useWorkspaceStore.setState({
      selectedTree: { id: "tree-1", name: "Family", role: "owner" },
      isReady: true,
    });
    useMemberStore.setState({ members: [KARL, EVA] });
    useGalleryStore.setState({ galleryImages: [], initialized: true });
  });

  it("names whose relative it is and asks only for the basics", () => {
    render(<NewRelativeSheet initial={{ kind: "parent", anchorId: "karl" }} />);

    expect(
      screen.getByRole("dialog", { name: "New parent of Karl Berger" }),
    ).toBeVisible();
    expect(screen.getByLabelText("Last Name")).toHaveValue("Berger");
    for (const gender of ["Male", "Female", "Other"])
      expect(screen.getByRole("radio", { name: gender })).not.toBeChecked();
    expect(screen.queryByLabelText("Baptismal Name")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "More details" }));
    expect(screen.getByLabelText("Baptismal Name")).toBeVisible();
  });

  it("keeps the gender empty unless one is chosen", async () => {
    render(<NewRelativeSheet initial={{ kind: "parent", anchorId: "karl" }} />);
    typeFirstName("Otto");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Save(?! and)/ }));
    });

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: "Otto", gender: null }),
      { addAnother: false },
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("stays open to add another", async () => {
    render(<NewRelativeSheet initial={{ kind: "parent", anchorId: "karl" }} />);
    typeFirstName("Otto");
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Save and add another" }),
      );
    });

    expect(onSave).toHaveBeenCalledWith(expect.anything(), {
      addAnother: true,
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("hides the picker when nobody in the tree fits", () => {
    render(
      <NewRelativeSheet initial={{ kind: "sibling", anchorId: "karl" }} />,
    );
    // Karl has no parents, so nobody can become his sibling.
    expect(screen.queryByText("Already in the tree?")).toBeNull();
  });

  it("offers the connection once a person is picked", async () => {
    render(<NewRelativeSheet initial={{ kind: "parent", anchorId: "karl" }} />);
    typeFirstName("Otto");
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(await screen.findByText("Eva Hofer"));

    const dialog = screen.getByRole("dialog", { name: /New parent/ });
    expect(
      within(dialog).getByText(
        "Eva Hofer will be connected as a parent of Karl Berger.",
      ),
    ).toBeVisible();
    expect(screen.getByLabelText("First Name")).not.toBeVisible();

    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: /^Connect/ }));
    });
    expect(onConnect).toHaveBeenCalledWith("eva");
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});
