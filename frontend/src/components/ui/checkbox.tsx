import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A native checkbox in the app's colours. `indeterminate` shows the dash for
 * "some of them", which HTML only offers as a DOM property.
 */
function Checkbox({
  className,
  indeterminate = false,
  ...props
}: Omit<React.ComponentProps<"input">, "type"> & { indeterminate?: boolean }) {
  const ref = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      data-slot="checkbox"
      className={cn(
        "block size-4 shrink-0 cursor-pointer rounded-sm accent-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        className,
      )}
      {...props}
    />
  );
}

export { Checkbox };
