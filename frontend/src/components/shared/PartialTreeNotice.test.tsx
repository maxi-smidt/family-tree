import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { useMemberStore } from "@/hooks/useMemberStore";
import { createMember } from "@/types/member";
import { PartialTreeNotice } from "./PartialTreeNotice";

const members = [createMember({ x: 0, y: 0 }), createMember({ x: 0, y: 0 })];

it("says how much of the tree is shown", () => {
  useMemberStore.setState({ members, windowed: true, totalMemberCount: 2500 });
  render(<PartialTreeNotice />);
  expect(screen.getByText("Showing 2 of 2500 people")).toBeInTheDocument();
});

it("stays silent when everyone is shown", () => {
  useMemberStore.setState({ members, windowed: true, totalMemberCount: 2 });
  const { container } = render(<PartialTreeNotice />);
  expect(container).toBeEmptyDOMElement();
});
