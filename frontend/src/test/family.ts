import type { Event } from "@/types/event";
import type { Member } from "@/types/member";

interface MemberInput extends Partial<Omit<Member, "id" | "date" | "parents">> {
  birth?: string;
  death?: string;
  father?: string;
  mother?: string;
}

export function makeMember(id: string, input: MemberInput = {}): Member {
  const { birth, death, father, mother, ...rest } = input;
  return {
    id,
    gender: "o",
    academicTitle: null,
    firstName: id,
    middleNames: null,
    baptismalName: null,
    lastName: "Hofer",
    maidenName: null,
    imageData: null,
    deceased: death !== undefined,
    adopted: false,
    date: { birth: birth ?? "", death: death ?? null },
    parents: { paternalParent: father ?? null, maternalParent: mother ?? null },
    additionalData: null,
    birthplace: null,
    hometown: null,
    cemetery: null,
    placesLived: [],
    isCollapsed: false,
    position: { x: 0, y: 0 },
    ...rest,
  };
}

export function makeEvent(
  eventType: string,
  date: string,
  linkedMemberIds: string[],
): Event {
  return {
    id: `${eventType}-${linkedMemberIds.join("-")}`,
    linkedMemberIds,
    eventType,
    date,
    location: null,
    description: null,
    createdAt: "2026-01-01T00:00:00Z",
    documentIds: [],
  };
}

export const FAMILY_NOW = new Date(2026, 0, 1);

/**
 * Three generations around Mia: her parents Karl and Eva (married 1960), her
 * brother Max, her aunt Rosa, and both pairs of grandparents. Nothing but the
 * name is known of Jan.
 */
export const FAMILY: Member[] = [
  makeMember("Josef", { birth: "1900", death: "1970", birthplace: "Linz" }),
  makeMember("Anna", {
    birth: "1905",
    death: "1990",
    maidenName: "Leitner",
    birthplace: "Wels",
  }),
  makeMember("Jan", { lastName: "Dvořák" }),
  makeMember("Marie", {
    birth: "1912",
    death: "1980",
    lastName: "Dvořák",
    maidenName: "Kučera",
  }),
  makeMember("Karl", {
    birth: "1930",
    death: "2000",
    father: "Josef",
    mother: "Anna",
    birthplace: "Linz",
  }),
  makeMember("Rosa", { birth: "1934", father: "Josef", mother: "Anna" }),
  makeMember("Eva", {
    birth: "1935",
    maidenName: "Dvořák",
    father: "Jan",
    mother: "Marie",
    birthplace: "Brno",
  }),
  makeMember("Max", {
    birth: "1962",
    father: "Karl",
    mother: "Eva",
    birthplace: "Linz",
  }),
  makeMember("Mia", {
    birth: "1970",
    father: "Karl",
    mother: "Eva",
    birthplace: "Wien",
  }),
];

export const FAMILY_EVENTS: Event[] = [
  makeEvent("marriage", "1960", ["Karl", "Eva"]),
];
