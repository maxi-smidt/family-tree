import { describe, expect, it } from "vitest";
import { ApiError } from "@/services/api";
import { accountErrorKey } from "./accountErrors";

describe("accountErrorKey", () => {
  it.each([
    [new ApiError(409, "Username already taken"), "username-taken"],
    [new ApiError(409, "Email already in use"), "email-taken"],
    [new ApiError(400, "Current password is incorrect"), "current-password"],
    [new ApiError(400, "Cannot demote the last admin"), "last-admin"],
    [new ApiError(400, "Cannot deactivate the last admin"), "last-admin"],
    [new ApiError(422, "Too long", ["password"]), "password-length"],
    [new ApiError(422, "Too long", ["new_password"]), "password-length"],
    [new ApiError(422, "Not an email", ["email"]), "email-invalid"],
    [new ApiError(422, "Something else", ["username"]), null],
    [new ApiError(500, "Internal Server Error"), null],
    [new TypeError("Failed to fetch"), null],
  ])("maps %s to %s", (error, key) => {
    expect(accountErrorKey(error)).toBe(key);
  });
});
