import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { MemberAvatar } from "@/components/shared/MemberAvatar";
import {
  MemberChip,
  memberFullName,
  shortLifeSpan,
} from "@/components/shared/MemberChip";
import { useMemberFamily } from "@/hooks/useMemberFamily";
import { useIsMobile } from "@/hooks/useMobile";
import type { Member } from "@/types/member";
import { PanelSection } from "./PanelSection";

/**
 * Parents, partners, children and siblings of a member, so the person panel
 * doubles as a way to walk the family. Relationships are changed on the
 * canvas, never here.
 */
export const MemberFamily = ({
  member,
  onOpenMember,
  layout = "chips",
  editing = false,
}: {
  member: Member;
  onOpenMember?: (memberId: string) => void;
  /**
   * `chips` groups people by relation (the side panel); `rows` lists each
   * relative on their own row, "Father · 1949–21", as on the phone profile.
   */
  layout?: "chips" | "rows";
  /** Say where relationships are changed. */
  editing?: boolean;
}) => {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.family" });
  const isMobile = useIsMobile();
  const groups = useMemberFamily(member);

  if (groups.length === 0 && !editing) return null;

  /** "Wife" says more than "Partner" when a group holds one kind of relative. */
  const groupLabel = (group: (typeof groups)[number]) =>
    group.key === "partners" && group.people.length === 1
      ? group.people[0].relation
      : group.label;

  return (
    <PanelSection title={t("title")}>
      {layout === "rows" && groups.length > 0 ? (
        <ul className="overflow-hidden rounded-2xl border bg-card">
          {groups.flatMap((group) =>
            group.people.map(({ member: person, relation }) => (
              <li
                key={`${group.key}-${person.id}`}
                className="border-t first:border-t-0"
              >
                <button
                  type="button"
                  disabled={!onOpenMember}
                  className="flex min-h-15 w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors enabled:cursor-pointer enabled:hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-100"
                  onClick={() => onOpenMember?.(person.id)}
                >
                  <MemberAvatar member={person} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {memberFullName(person)}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[relation, shortLifeSpan(person)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {onOpenMember && (
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4.5 shrink-0 text-muted-foreground"
                    />
                  )}
                </button>
              </li>
            )),
          )}
        </ul>
      ) : (
        <dl className="flex flex-col gap-2">
          {groups.map((group) => (
            <div
              key={group.key}
              className="grid grid-cols-[5.5rem_1fr] items-start gap-2"
            >
              <dt className="pt-1.5 text-[13px] text-muted-foreground">
                {groupLabel(group)}
              </dt>
              <dd className="m-0 flex flex-wrap gap-1.5">
                {group.people.map(({ member: person, relation }) => (
                  <MemberChip
                    key={person.id}
                    member={person}
                    title={`${memberFullName(person)} · ${relation}`}
                    onOpen={onOpenMember}
                  />
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {editing && (
        <p className="mt-2.5 text-xs text-muted-foreground">
          {isMobile ? t("edit-hint-phone") : t("edit-hint")}
        </p>
      )}
    </PanelSection>
  );
};
