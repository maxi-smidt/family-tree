/**
 * Shared UI interaction helpers used across multiple spec files.
 *
 * Plain exported functions rather than fixtures: the caller already has a
 * `page` (from any fixture) and, for `loginAs`, supplies which user to log in
 * as — there's no single fixed value to bake into a fixture the way
 * `adminPage` bakes in the admin account.
 */

import { expect, type Page } from "@playwright/test";

export interface LoginCredentials {
  username: string;
  password: string;
}

/**
 * Log in via the UI login form so the SPA's auth store is properly
 * initialised (JWT stored in memory, not just a network cookie).
 * Uses ID selectors — label text is locale-dependent (e.g. "Benutzername" in DE).
 */
export async function loginAs(
  page: Page,
  user: LoginCredentials,
): Promise<void> {
  await page.goto("/");
  await expect(page.locator("#username")).toBeVisible({ timeout: 15_000 });
  await page.locator("#username").fill(user.username);
  await page.locator("#password").fill(user.password);
  await page.locator('button[type="submit"]').click();
  // Wait for the login form to disappear (auth store transitions to "authenticated")
  await expect(page.locator("#username")).not.toBeVisible({
    timeout: 15_000,
  });
}

/**
 * Open the tree selector and pick the tree with the given name. No-ops if
 * that tree is already selected (e.g. after a reload that auto-restores the
 * last-opened tree).
 */
export async function selectTree(page: Page, name: string): Promise<void> {
  const selector = page.locator('[data-testid="tree-selector"]');
  await expect(selector).toBeVisible({ timeout: 15_000 });
  if ((await selector.textContent())?.includes(name)) return;
  await selector.click();
  const option = page.getByRole("option").filter({ hasText: name });
  await expect(option).toHaveCount(1);
  await option.click();
  await expect(selector).toContainText(name, { timeout: 15_000 });
}

/**
 * Find `query` with the header's search and pick the person matching `name`.
 * On the tree this centres them on the canvas; on any other page it opens
 * their panel.
 */
export async function searchPerson(
  page: Page,
  query: string,
  name: string | RegExp,
): Promise<void> {
  await page.getByRole("button", { name: /^Search people/ }).click();
  await page.getByPlaceholder("Search people, places, events").fill(query);
  await page.getByRole("option", { name }).first().click();
}

/**
 * Open the canvas's "Whole family ▾" menu — sections and saved views —
 * unless it is already open. Selecting an entry (or
 * opening one of its dialogs) closes it again, so call this before each
 * interaction with its contents.
 */
export async function openWorkspaceMenu(page: Page): Promise<void> {
  const menu = page.getByRole("dialog", { name: "Workspace navigation" });
  // A popover that is animating closed is still visible but about to vanish,
  // so only an open one counts as already shown.
  const openMenu = menu.and(page.locator('[data-state="open"]'));
  if (await openMenu.isVisible()) return;
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: /sections and saved views/ }).click();
  await expect(openMenu).toBeVisible();
}

/**
 * Open a main view from the left navigation (Tree, People, Timeline, …).
 * Replaces the old top tab strip.
 */
export async function openView(
  page: Page,
  name: string | RegExp,
): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("button", { name })
    .click();
}
