import { useId, type ReactNode } from "react";

interface PanelSectionProps {
  title: ReactNode;
  /** Shown after the title, e.g. how many entries there are. */
  count?: number;
  /** Buttons at the end of the heading row. */
  actions?: ReactNode;
  children?: ReactNode;
}

/** One titled part of the person panel. */
export function PanelSection({
  title,
  count,
  actions,
  children,
}: PanelSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <div className="mb-2 flex min-h-7 items-center justify-between gap-2">
        <h3
          id={headingId}
          className="text-xs font-semibold tracking-wider text-muted-foreground uppercase"
        >
          {title}
          {!!count && (
            <span className="tabular-nums">
              {" · "}
              {count}
            </span>
          )}
        </h3>
        {actions && (
          <div className="flex flex-wrap justify-end gap-1.5">{actions}</div>
        )}
      </div>
      {children}
    </section>
  );
}
