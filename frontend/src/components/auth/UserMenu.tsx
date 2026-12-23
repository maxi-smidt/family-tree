import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { KeyRound, LogOut, Settings, Shield } from "lucide-react";
import { useAuthStore } from "@/hooks/useAuthStore";
import { useAdminViewStore } from "@/hooks/useAdminViewStore";
import { useUserSettingsViewStore } from "@/hooks/useUserSettingsViewStore";
import { ChangePasswordDialog } from "@/components/auth/ChangePasswordDialog";
import { AccountAvatar } from "@/components/auth/AccountAvatar";
import { useOptionalSidebar } from "@/components/ui/sidebar";
import { useNavEntries } from "@/hooks/useNavEntries";
import { useTranslation } from "react-i18next";

export const UserMenu = () => {
  const { t } = useTranslation(undefined, { keyPrefix: "auth.user-menu" });
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const openAdmin = useAdminViewStore((s) => s.openAdmin);
  const openSettings = useUserSettingsViewStore((s) => s.openSettings);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const sidebar = useOptionalSidebar();
  const { account, open, isActive } = useNavEntries(() =>
    sidebar?.setOpenMobile(false),
  );
  const waiting = account.reduce((sum, entry) => sum + (entry.badge ?? 0), 0);

  if (!user) return null;

  const profileName =
    [user.first_name, user.last_name].filter(Boolean).join(" ") ||
    user.full_name ||
    user.username;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="h-auto min-w-0 flex-1 justify-start gap-2.5 px-1.5 py-1.5"
          >
            <AccountAvatar
              user={user}
              className="h-8 w-8 bg-primary-soft text-xs text-primary"
            />
            <span className="flex min-w-0 flex-col items-start text-left">
              <span className="w-full truncate text-sm font-semibold">
                {user.username}
              </span>
              <span className="w-full truncate text-xs font-normal text-muted-foreground">
                {profileName !== user.username
                  ? profileName
                  : user.is_admin
                    ? t("role-admin")
                    : t("role-member")}
              </span>
            </span>
            {waiting > 0 && (
              <span
                aria-label={t("waiting", { count: waiting })}
                className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-md bg-primary-soft px-1 text-xs font-medium text-primary tabular-nums"
              >
                {waiting}
              </span>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel className="truncate">
            {profileName}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {account.map((entry) => {
            const Icon = entry.icon;
            return (
              <DropdownMenuItem
                key={entry.key}
                aria-current={isActive(entry) ? "page" : undefined}
                onClick={() => open(entry)}
              >
                <Icon className="h-4 w-4" />
                {entry.label}
                {!!entry.badge && (
                  <span className="ml-auto text-xs font-medium text-primary tabular-nums">
                    {entry.badge}
                  </span>
                )}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          {user.auth_provider === "local" && (
            <DropdownMenuItem onClick={() => setPasswordOpen(true)}>
              <KeyRound className="h-4 w-4" />
              {t("change-password")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => openSettings()}>
            <Settings className="h-4 w-4" />
            {t("settings")}
          </DropdownMenuItem>
          {user.is_admin && (
            <DropdownMenuItem onClick={() => openAdmin()}>
              <Shield className="h-4 w-4" />
              {t("admin")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={logout}>
            <LogOut className="h-4 w-4" />
            {t("logout")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ChangePasswordDialog
        isOpen={passwordOpen}
        onClose={() => setPasswordOpen(false)}
      />
    </>
  );
};
