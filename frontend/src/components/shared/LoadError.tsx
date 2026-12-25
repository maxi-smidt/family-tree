import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

/** Shown in place of content that failed to load, so it isn't taken for empty. */
export function LoadError({
  onRetry,
  className = "flex-1",
}: {
  onRetry: () => void;
  className?: string;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "common" });
  return (
    <Empty className={className} role="alert">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CircleAlert className="text-destructive" />
        </EmptyMedia>
        <EmptyTitle>{t("load-error")}</EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" onClick={onRetry}>
          {t("retry")}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
