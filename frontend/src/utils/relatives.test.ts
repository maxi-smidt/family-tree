import { describe, expect, it } from "vitest";
import { createMember, type Member } from "@/types/member";
import {
  eligibleRelatives,
  relativeBlocker,
  relativeLinks,
  startRelative,
  suggestedLastName,
} from "./relatives";

function person(id: string, overrides: Partial<Member> = {}): Member {
  return { ...createMember({ x: 0, y: 0 }), id, firstName: id, ...overrides };
}

const childOf = (paternal: string | null, maternal: string | null = null) => ({
  parents: { paternalParent: paternal, maternalParent: maternal },
});

const partnerOf = (from: string, to: string) => ({
  relations: [{ fromMemberId: from, toMemberId: to, relationType: "married" }],
});

const ids = (members: Member[]) => members.map((m) => m.id);

// grandpa -> father + mother -> karl (married to maria) -> lea; plus a loner
const FAMILY = [
  person("grandpa"),
  person("father", {
    gender: "m",
    lastName: "Berger",
    ...childOf("grandpa"),
    ...partnerOf("father", "mother"),
  }),
  person("mother", { gender: "f", lastName: "Berger", maidenName: "Huber" }),
  person("karl", {
    gender: "m",
    lastName: "Berger",
    ...childOf("father", "mother"),
    ...partnerOf("karl", "maria"),
  }),
  person("maria", { gender: "f", lastName: "Hofer" }),
  person("lea", { lastName: "Berger", ...childOf("karl") }),
  person("loner"),
];

describe("starting a relative", () => {
  it("assumes the only partner is a child's other parent", () => {
    expect(startRelative("child", "maria", FAMILY)).toEqual({
      kind: "child",
      anchorId: "maria",
      otherParentId: "karl",
    });
    expect(startRelative("child", "loner", FAMILY)).toMatchObject({
      otherParentId: null,
    });
  });

  it("does not guess between several partners", () => {
    const members = [...FAMILY, person("second", partnerOf("second", "karl"))];
    expect(startRelative("child", "karl", members)).toMatchObject({
      otherParentId: null,
    });
  });

  it("blocks a third parent, and siblings of someone without parents", () => {
    const [grandpa, father, , karl] = FAMILY;
    expect(relativeBlocker("parent", karl)).toBe("parents-complete");
    expect(relativeBlocker("parent", father)).toBeNull();
    expect(relativeBlocker("sibling", grandpa)).toBe("parents-missing");
    expect(relativeBlocker("sibling", father)).toBeNull();
  });
});

describe("suggested last name", () => {
  it("gives a child the father's name, also when added to the mother", () => {
    const relative = startRelative("child", "maria", FAMILY);
    expect(suggestedLastName(relative, FAMILY)).toBe("Berger");
  });

  it("gives parents and siblings the birth name", () => {
    for (const kind of ["parent", "sibling"] as const) {
      expect(suggestedLastName({ kind, anchorId: "mother" }, FAMILY)).toBe(
        "Huber",
      );
    }
  });

  it("makes no guess for a partner", () => {
    const relative = startRelative("partner", "karl", FAMILY);
    expect(suggestedLastName(relative, FAMILY)).toBe("");
  });
});

describe("relative links", () => {
  const links = (...args: Parameters<typeof relativeLinks>) =>
    relativeLinks(...args).map(
      (r) => `${r.fromMemberId}>${r.toMemberId}:${r.relationType}`,
    );

  it("connects a new person to everyone the relation implies", () => {
    const link = (
      kind: "parent" | "partner" | "child" | "sibling",
      id: string,
    ) => links(startRelative(kind, id, FAMILY), "new", FAMILY);
    expect(link("parent", "father")).toEqual(["father>new:parent"]);
    expect(link("partner", "loner")).toEqual(["loner>new:partner"]);
    expect(link("child", "karl")).toEqual([
      "new>karl:parent",
      "new>maria:parent",
    ]);
    expect(link("sibling", "karl")).toEqual([
      "new>father:parent",
      "new>mother:parent",
    ]);
  });

  it("leaves the parent an existing person already has in place", () => {
    const members = [...FAMILY, person("step", childOf("loner"))];
    expect(
      links(startRelative("child", "karl", members), "step", members),
    ).toEqual(["step>karl:parent"]);
  });
});

describe("eligible people already in the tree", () => {
  const eligible = (
    kind: "parent" | "partner" | "child" | "sibling",
    id: string,
  ) => ids(eligibleRelatives(startRelative(kind, id, FAMILY), FAMILY));

  it("never offers descendants as parents", () => {
    expect(eligible("parent", "father")).toEqual(["mother", "maria", "loner"]);
  });

  it("never offers ancestors, own children or people with two parents as children", () => {
    // karl's partner maria is the assumed other parent, so she is out as well.
    expect(eligible("child", "karl")).toEqual(["loner"]);
  });

  it("does not offer parents, children or the current partner as a partner", () => {
    expect(eligible("partner", "karl")).toEqual(["grandpa", "loner"]);
  });

  it("offers as siblings only people who can take the same parents", () => {
    expect(eligible("sibling", "karl")).toEqual(["maria", "loner"]);
  });
});
