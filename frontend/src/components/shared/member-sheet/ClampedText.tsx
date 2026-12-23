import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

/** Long text cut after a few lines, with "Read more" when something is hidden. */
export function ClampedText({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "sheet.member-sheet" });
  const contentRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  // Markdown renders later than this component, and the panel can be resized.
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content || expanded) return;
    const measure = () =>
      setOverflows(content.scrollHeight > content.clientHeight + 4);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    for (const child of content.children) observer.observe(child);
    return () => observer.disconnect();
  }, [children, expanded]);

  return (
    <div>
      <div
        ref={contentRef}
        className={cn(
          !expanded && "max-h-[5.75rem] overflow-hidden",
          !expanded &&
            overflows &&
            "[mask-image:linear-gradient(to_bottom,black_65%,transparent)]",
          className,
        )}
      >
        {children}
      </div>
      {(overflows || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          className="mt-1 cursor-pointer rounded-sm text-[13px] font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? t("show-less") : t("read-more")}
        </button>
      )}
    </div>
  );
}
