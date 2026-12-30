import { describe, expect, it } from "vitest";
import { makeMember } from "@/test/family";
import { knownPlaces, matchingPlaces, placeName } from "./places";

describe("places", () => {
  it("lists the places in use, the most used first", () => {
    const members = [
      makeMember("a", { birthplace: "Linz", hometown: "Wels" }),
      makeMember("b", { birthplace: "Wels ", cemetery: "" }),
    ];
    expect(knownPlaces(members)).toEqual(["Wels", "Linz"]);
  });

  it("matches the start of any word, whatever the accents and case", () => {
    const places = ["St. Pölten", "Linz", "Linz an der Donau", "Berlinz"];
    expect(matchingPlaces(places, "linz")).toEqual(["Linz an der Donau"]);
    expect(matchingPlaces(places, "Polt")).toEqual(["St. Pölten"]);
    expect(matchingPlaces(places, " ")).toEqual([]);
  });

  it("leaves the postcode out of a name from the map", () => {
    expect(placeName("Linz, Oberösterreich, 4010, Österreich")).toBe(
      "Linz, Oberösterreich, Österreich",
    );
  });
});
