export const MEMBER_SHEET_TABS = [
  "overview",
  "timeline",
  "media",
  "research",
] as const;

export type MemberSheetTab = (typeof MEMBER_SHEET_TABS)[number];
export type MemberSheetMode = "view" | "edit";

export interface MemberSheetState {
  memberId: string;
  tab: MemberSheetTab;
  mode: MemberSheetMode;
}

/** Tab names from before the redesign, still found in shared links. */
const FORMER_TABS: Record<string, MemberSheetTab> = {
  identity: "overview",
  life: "overview",
  relations: "overview",
  records: "timeline",
};

/** The tab a link asks for; anything unknown opens the overview. */
export function parseMemberSheetTab(value: string | null): MemberSheetTab {
  if (!value) return "overview";
  if (MEMBER_SHEET_TABS.includes(value as MemberSheetTab)) {
    return value as MemberSheetTab;
  }
  return FORMER_TABS[value] ?? "overview";
}
