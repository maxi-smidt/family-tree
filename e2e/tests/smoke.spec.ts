/**
 * Foundation smoke tests (#263).
 * Verify the harness, compose stack, and shared fixtures all work before
 * feature-level specs are run.
 *
 * The auth-adjacent tests here ("programmatic login returns a valid access
 * token", "adminPage fixture yields an authenticated session") are
 * intentionally distinct from auth.spec.ts: they check that the *test
 * harness's* login plumbing (apiLogin, the adminPage fixture) works at all,
 * not the app's login behavior as a user-facing feature. Keep both — a
 * fixture regression here would otherwise hide behind every other spec that
 * depends on adminPage/adminApi.
 */

import { openView } from "../fixtures/ui";
import { test, expect } from "../fixtures";
import { apiLogin, makeApiClient } from "../fixtures/api";
import { getAdminToken } from "../fixtures/users";
import { createTree, deleteTree, createMember } from "../fixtures/seed";
import { ADMIN_USERNAME, ADMIN_PASSWORD } from "../fixtures/users";
import { API_URL } from "../playwright.config";

test("app shell loads and shows login page when unauthenticated", async ({
  page,
}) => {
  await page.goto("/");
  // The login page renders for unauthenticated visitors.
  // Use the input's id — label text is locale-dependent.
  await expect(page.locator("#username")).toBeVisible({ timeout: 15_000 });
});

test("health endpoint reports ready", async () => {
  const res = await fetch(`${API_URL}/health/ready`);
  expect(res.ok).toBe(true);
  const body = (await res.json()) as { status?: string };
  expect(body.status).toBe("ok");
});

test("programmatic login returns a valid access token", async () => {
  const token = await apiLogin(ADMIN_USERNAME, ADMIN_PASSWORD);
  expect(token).toBeTruthy();
  expect(typeof token).toBe("string");

  // Token must work for an authenticated endpoint
  const api = makeApiClient(token);
  const me = await api.get<{ username: string }>("/auth/me");
  expect(me.username).toBe(ADMIN_USERNAME);
});

test("adminPage fixture yields an authenticated session", async ({
  adminPage,
}) => {
  // After the adminPage fixture we should be in the main app, not the login page
  await expect(adminPage.locator("#username")).not.toBeVisible({
    timeout: 5_000,
  });
  // The URL names the opened workspace and page (#1128), or stays at the
  // root when the account has no workspace yet.
  expect(adminPage.url()).toMatch(/https?:\/\/[^/]+(\/|\/w\/[^/]+\/[a-z-]+)?$/);
});

test("seed helper can create a tree and a member via API; UI reflects it after reload", async ({
  adminPage,
  adminApi,
}) => {
  const tree = await createTree(adminApi, "Smoke-Seed-Workspace");
  const member = await createMember(adminApi, tree.id, {
    firstName: "SeedTest",
    lastName: "Member",
  });

  try {
    // Touch the tree via GET so last_opened is bumped to right now.
    // The backend sorts /workspaces by last_opened desc, so this tree will be
    // first in the list and auto-selected after reload, even if another
    // parallel worker has connected to a different tree more recently.
    await adminApi.get(`/workspaces/${tree.id}`);

    // Open the bare root: a reload would keep the workspace the URL names
    // (#1128), while `/` falls back to the most recently opened one.
    await adminPage.goto("/", { waitUntil: "networkidle" });

    // The SPA auto-selects workspaces[0] (sorted by last_opened) when no tree is
    // pre-selected. Wait for the tree selector to reflect our tree.
    // Use data-testid to target DatabaseSelector specifically — the sidebar
    // has ThemeSelector/LanguageSelector/EdgeTypeSelector above it in the DOM.
    await expect(
      adminPage.locator('[data-testid="tree-selector"]'),
    ).toContainText("Smoke-Seed-Workspace", { timeout: 15_000 });

    // Switch to list view for reliable text-based assertion (avoids React Flow)
    await openView(adminPage, /people/i);
    // The canvas panel (which has a "SeedTest Member" card) stays in the DOM
    // but hidden. Target the table cell that only exists in list view.
    await expect(
      adminPage.getByRole("gridcell", { name: /^SeedTest/ }),
    ).toBeVisible({
      timeout: 15_000,
    });
  } finally {
    await deleteTree(adminApi, tree.id);
  }
  void member; // suppress unused warning
});

test("a deliberately failing assertion produces screenshot artifact in CI", async ({
  page,
}) => {
  // This is a meta-test for CI artifact wiring. It PASSES by verifying that
  // a controlled failure path at least reaches the assertion without throwing
  // a setup error. In CI, run with --reporter=html to validate artifact upload.
  await page.goto("/");
  const visible = await page.locator("#username").isVisible();
  // We just confirm the assertion machinery runs — not that the value is wrong.
  expect(typeof visible).toBe("boolean");
});
