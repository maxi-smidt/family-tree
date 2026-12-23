import { ReactNode, useState } from "react";
import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import { Location } from "@/components/shared/Location";
import { cn } from "@/lib/utils";

interface ContentCardProps {
  icon: LucideIcon;
  title: ReactNode;
  /**
   * Names the expand button. Needed when the title or metadata hold buttons
   * of their own, which can't sit inside another button.
   */
  toggleLabel?: string;
  location?: string | null;
  description?: string | null;
  metadata?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  collapsible?: boolean;
  expanded?: boolean;
  onShowLocationOnMap?: () => void;
}

/**
 * Shared presentation for member-linked narrative content. It keeps the title,
 * place, details and actions in the same visual order whether the item
 * is shown in a member sheet or on the timeline.
 */
export function ContentCard({
  icon: Icon,
  title,
  toggleLabel,
  location,
  description,
  metadata,
  actions,
  children,
  className,
  collapsible = false,
  expanded,
  onShowLocationOnMap,
}: ContentCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const hasDetails = Boolean(description);
  const canCollapse = collapsible && hasDetails;
  const showDetails = expanded ?? (canCollapse ? isExpanded : true);

  const heading = (
    <>
      {canCollapse &&
        (showDetails ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        ))}
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="truncate font-semibold">{title}</span>
      {metadata}
    </>
  );

  return (
    <div
      className={cn(
        "rounded-lg border bg-card p-3 text-sm transition-colors hover:bg-accent/50",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {canCollapse && toggleLabel ? (
            // The button lies behind the heading, so the whole row still
            // expands while the names in it stay clickable.
            <div className="relative mb-1 flex items-center gap-2">
              <button
                type="button"
                aria-expanded={showDetails}
                aria-label={toggleLabel}
                onClick={() => setIsExpanded((value) => !value)}
                className="absolute inset-0 cursor-pointer rounded-sm"
              />
              <div className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-2 [&_button]:pointer-events-auto">
                {heading}
              </div>
            </div>
          ) : canCollapse ? (
            <button
              type="button"
              aria-expanded={showDetails}
              onClick={() => setIsExpanded((value) => !value)}
              className="mb-1 flex w-full items-center gap-2 text-left"
            >
              {heading}
            </button>
          ) : (
            <div className="mb-1 flex items-center gap-2">{heading}</div>
          )}

          {location && (
            <Location
              location={location}
              onShowOnMap={onShowLocationOnMap}
              className="text-muted-foreground"
            />
          )}

          {hasDetails && showDetails && (
            <p className="mt-2 whitespace-pre-wrap text-sm">{description}</p>
          )}
          {children}
        </div>
        {actions && <div className="flex shrink-0 gap-1">{actions}</div>}
      </div>
    </div>
  );
}
