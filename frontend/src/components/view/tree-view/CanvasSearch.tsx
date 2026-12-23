import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { memberFullName } from "@/components/shared/MemberChip";
import { type PersonHit, usePeopleSearch } from "@/hooks/usePeopleSearch";
import { cn } from "@/lib/utils";
import { birthNameContext, formatMemberSubLabel } from "@/utils/memberUtils";

const MAX_RESULTS = 8;

interface CanvasSearchProps {
  workspaceId: string;
  onSelect: (memberId: string) => void;
  className?: string;
}

/**
 * Finds a person on a public tree, which has no header and so none of the
 * app's own search (`GlobalSearch`).
 */
export const CanvasSearch = ({
  workspaceId,
  onSelect,
  className,
}: CanvasSearchProps) => {
  const { t } = useTranslation(undefined, { keyPrefix: "tree-view.search" });
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const { people, searching } = usePeopleSearch(query, {
    enabled: isOpen,
    workspaceId,
    limit: MAX_RESULTS,
    otherWorkspaces: false,
  });

  // Keep the active option in range whenever the result set changes.
  useEffect(() => setActiveIndex(0), [people]);

  // Close the dropdown when clicking outside the search box.
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as globalThis.Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen]);

  const select = (person: PersonHit) => {
    setIsOpen(false);
    onSelect(person.id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      setIsOpen(false);
      return;
    }
    if (people.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % people.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + people.length) % people.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const person = people[activeIndex];
      if (person) select(person);
    }
  };

  return (
    <div ref={containerRef} className={cn("w-64", className)}>
      <div className="relative">
        <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          value={query}
          placeholder={t("placeholder")}
          onChange={(event) => {
            setQuery(event.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={onKeyDown}
          className="pl-8 pr-8 bg-background shadow-md"
        />
        {query && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute right-1 top-1/2 -translate-y-1/2"
            onClick={() => {
              setQuery("");
              setIsOpen(false);
            }}
            aria-label={t("clear")}
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {isOpen && query.trim() && (
        <ul className="mt-1 max-h-80 overflow-auto rounded-md border bg-popover text-popover-foreground shadow-md">
          {people.map((person, index) => {
            const sublabel = formatMemberSubLabel(
              person.maidenName,
              person.date.birth,
              (name) =>
                t("nee", { name, context: birthNameContext(person.gender) }),
            );
            return (
              <li key={person.id}>
                <button
                  type="button"
                  className={cn(
                    "flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground",
                    index === activeIndex && "bg-accent text-accent-foreground",
                  )}
                  onPointerEnter={() => setActiveIndex(index)}
                  onClick={() => select(person)}
                >
                  <span className="font-medium">
                    {memberFullName(person) || t("unnamed")}
                  </span>
                  {sublabel && (
                    <span className="text-xs text-muted-foreground">
                      {sublabel}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {people.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground">
              {searching ? t("searching") : t("no-results")}
            </li>
          )}
        </ul>
      )}
    </div>
  );
};
