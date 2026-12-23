import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveViewStore } from "@/hooks/useActiveViewStore";
import { useAuthStore } from "@/hooks/useAuthStore";
import { useFriendStore } from "@/hooks/useFriendStore";
import { useIdentityLinkStore } from "@/hooks/useIdentityLinkStore";
import { UserMenu } from "./UserMenu";

vi.mock("@/components/auth/ChangePasswordDialog", () => ({
  ChangePasswordDialog: () => null,
}));

const openMenu = () =>
  fireEvent.pointerDown(screen.getByRole("button"), {
    button: 0,
    ctrlKey: false,
  });

describe("UserMenu", () => {
  beforeEach(() => {
    useAuthStore.setState({
      user: { id: "u1", username: "maria", auth_provider: "local" } as never,
    });
    useFriendStore.getState().clear();
    useIdentityLinkStore.getState().clear();
    useActiveViewStore.setState({ activeView: "tree-view" });
  });

  it("leads to Friends", () => {
    render(<UserMenu />);
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Friends" }));
    expect(useActiveViewStore.getState().activeView).toBe("friends-view");
  });

  it("lists Identity links only once there is one or a request", () => {
    const { unmount } = render(<UserMenu />);
    openMenu();
    expect(
      screen.queryByRole("menuitem", { name: "Identity links" }),
    ).not.toBeInTheDocument();
    unmount();

    useIdentityLinkStore.setState({ incomingClaims: [{ id: "c1" } as never] });
    render(<UserMenu />);
    // The request also shows on the closed menu.
    expect(screen.getByLabelText("1 request waiting")).toBeInTheDocument();
    openMenu();
    expect(
      screen.getByRole("menuitem", { name: /Identity links/ }),
    ).toBeInTheDocument();
  });
});
