import { describe, expect, it } from "vitest";
import { isPublicTreeOnly } from "@/types/workspace";

describe("isPublicTreeOnly", () => {
  const link = { id: "w", name: "Weber", public_hide_living: true };

  it("is true only without a role on a link that hides living people", () => {
    expect(isPublicTreeOnly(link)).toBe(true);
    expect(isPublicTreeOnly({ ...link, role: "viewer" })).toBe(false);
    expect(isPublicTreeOnly({ ...link, public_hide_living: false })).toBe(
      false,
    );
  });
});
