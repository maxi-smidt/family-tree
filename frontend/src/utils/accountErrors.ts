import { ApiError } from "@/services/api";

/**
 * The i18n key (below `auth.account-errors`) that names what was wrong with an
 * account change, or null when the server gave no reason we have a text for.
 */
export function accountErrorKey(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 422) {
    if (error.fields.some((field) => field.endsWith("password")))
      return "password-length";
    if (error.fields.includes("email")) return "email-invalid";
    return null;
  }
  if (error.message === "Username already taken") return "username-taken";
  if (error.message === "Email already in use") return "email-taken";
  if (error.message === "Current password is incorrect")
    return "current-password";
  if (error.message.endsWith("the last admin")) return "last-admin";
  return null;
}
