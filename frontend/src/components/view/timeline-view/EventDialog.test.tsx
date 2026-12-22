import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useDocumentStore } from "@/hooks/useDocumentStore";
import { useEventStore } from "@/hooks/useEventStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useStoryStore } from "@/hooks/useStoryStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import i18n from "@/i18n/i18n";
import { createMember } from "@/types/member";
import { TimelineView } from "./TimelineView";

const DIALOG = "sheet.member-sheet.events.dialog";

describe("adding an event from the timeline", () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      isReady: true,
      selectedTree: { id: "tree-1", name: "Family", role: "owner" },
    });
    useMemberStore.setState({
      members: [
        {
          ...createMember({ x: 0, y: 0 }),
          id: "ada",
          firstName: "Ada",
          lastName: "Lovelace",
        },
      ],
    });
    useEventStore.setState({ events: [], initialized: true });
    useStoryStore.setState({ stories: [], initialized: true });
    useDocumentStore.setState({ documents: [], initialized: true });
  });

  it("starts without a person or a date", async () => {
    render(<TimelineView />);
    screen.getByRole("button", { name: "Add event" }).click();

    const dialog = await screen.findByRole("dialog");
    expect(dialog).not.toHaveTextContent("Ada Lovelace");
    expect(dialog).toHaveTextContent(
      i18n.t(`${DIALOG}.linked-members-placeholder`),
    );
    expect(
      screen.getByLabelText(i18n.t(`${DIALOG}.date-placeholder`)),
    ).toHaveValue("");
  });
});
