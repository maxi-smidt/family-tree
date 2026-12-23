import { describe, expect, it } from "vitest";
import i18n from "@/i18n/i18n";
import { describeChanges } from "./activityDiff";

const describeInWords = (
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) => describeChanges(before, after, i18n.t);

describe("describeChanges", () => {
  it("names the fields and formats their values", () => {
    expect(
      describeInWords(
        {
          first_name: "Ana",
          gender: "m",
          deceased: false,
          date_of_birth: null,
        },
        {
          first_name: "Anna",
          gender: "f",
          deceased: true,
          date_of_birth: "1895-06-04",
        },
      ),
    ).toEqual([
      {
        field: "first_name",
        label: "First name",
        values: { before: "Ana", after: "Anna" },
      },
      {
        field: "gender",
        label: "Gender",
        values: { before: "male", after: "female" },
      },
      {
        field: "deceased",
        label: "Deceased",
        values: { before: "No", after: "Yes" },
      },
      {
        field: "date_of_birth",
        label: "Date of birth",
        values: { before: "—", after: "Jun 4, 1895" },
      },
    ]);
  });

  it("lists only the areas whose access changed", () => {
    expect(
      describeInWords(
        { levels: { tree: "view", gallery: "view" } },
        { levels: { tree: "view", gallery: "edit" } },
      ),
    ).toEqual([
      {
        field: "levels.gallery",
        label: "Photos",
        values: { before: "View", after: "Edit" },
      },
    ]);
  });

  it("does not show ids and stored lists", () => {
    expect(
      describeInWords(
        { owner_id: "2f1c", places_lived: null },
        { owner_id: "9a7b", places_lived: '[{"place":"Graz"}]' },
      ),
    ).toEqual([
      { field: "owner_id", label: "Owner" },
      { field: "places_lived", label: "Places lived" },
    ]);
  });

  it("falls back to plain letters for a field it doesn't know", () => {
    expect(describeInWords({ eye_color: "a" }, { eye_color: "b" })).toEqual([
      {
        field: "eye_color",
        label: "eye color",
        values: { before: "a", after: "b" },
      },
    ]);
  });
});
