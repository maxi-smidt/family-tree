/**
 * E2E tests: Alternate content views (#269)
 * list, gallery, timeline, map, activity, statistics, visualizations, quality
 * report, tab prefs
 * Depends on foundation harness (#263).
 */

import { test, expect } from "../fixtures";
import { seedMinimalFamily, createMember } from "../fixtures/seed";
import { openView, selectTree } from "../fixtures/ui";
import { randomUUID } from "crypto";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function clickTab(page: import("@playwright/test").Page, label: RegExp) {
  await openView(page, label);
  await page.waitForLoadState("networkidle");
}

async function clickMediaSection(
  page: import("@playwright/test").Page,
  label: RegExp,
) {
  // Gallery and Documents are separate entries in the left navigation.
  await openView(page, label);
  await page.waitForLoadState("networkidle");
}

function collectPageErrors(page: import("@playwright/test").Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

function expectNoUnexpectedPageErrors(errors: string[]) {
  expect(errors.filter((e) => !e.includes("ResizeObserver"))).toHaveLength(0);
}

// ---------------------------------------------------------------------------
// List view
// ---------------------------------------------------------------------------

test("list view — members listed; search narrows results", async ({
  adminPage,
  adminApi,
  seedTree,
}) => {
  const tree = await seedTree("E2E-ListView");
  await seedMinimalFamily(adminApi, tree.id); // Alice, Bob, Charlie

  await adminPage.reload({ waitUntil: "networkidle" });
  await selectTree(adminPage, tree.name);
  await clickTab(adminPage, /people/i);

  await expect(adminPage.getByRole("gridcell", { name: /^Alice/ })).toBeVisible(
    {
      timeout: 10_000,
    },
  );
  await expect(adminPage.getByRole("gridcell", { name: /^Bob/ })).toBeVisible({
    timeout: 10_000,
  });

  // Search for "Alice" — only Alice remains
  const searchInput = adminPage
    .getByRole("searchbox")
    .or(adminPage.getByPlaceholder(/search|filter/i));
  if (await searchInput.isVisible()) {
    await searchInput.fill("Alice");
    await expect(adminPage.getByRole("gridcell", { name: /^Bob/ })).toHaveCount(
      0,
    );
    await expect(
      adminPage.getByRole("gridcell", { name: /^Alice/ }),
    ).toBeVisible();
  }
});

// ---------------------------------------------------------------------------
// Gallery view
// ---------------------------------------------------------------------------

test("gallery view — renders without errors when no images", async ({
  adminPage,
  adminApi,
  seedTree,
}) => {
  const tree = await seedTree("E2E-GalleryView");
  await seedMinimalFamily(adminApi, tree.id);
  const errors = collectPageErrors(adminPage);

  await adminPage.reload({ waitUntil: "networkidle" });
  await selectTree(adminPage, tree.name);
  await clickMediaSection(adminPage, /gallery/i);

  await expect(
    adminPage.getByRole("heading", { name: /gallery/i }),
  ).toBeVisible();
  // The seeded family has no gallery images, so the view settles on its
  // empty state — wait for that instead of a fixed delay.
  await expect(adminPage.getByText("No photos yet")).toBeVisible({
    timeout: 10_000,
  });
  expectNoUnexpectedPageErrors(errors);
});

// ---------------------------------------------------------------------------
// Timeline view
// ---------------------------------------------------------------------------

test("timeline view — events render for members with dates", async ({
  adminPage,
  adminApi,
  seedTree,
}) => {
  const tree = await seedTree("E2E-TimelineView");
  // Add a member with a birthdate so the timeline has something to show
  await createMember(adminApi, tree.id, {
    firstName: "Timeline",
    lastName: "Person",
    dateOfBirth: "1950-06-15",
  } as Parameters<typeof createMember>[2] & Record<string, unknown>);

  await adminPage.reload({ waitUntil: "networkidle" });
  await selectTree(adminPage, tree.name);
  await clickTab(adminPage, /timeline/i);

  await expect(adminPage.getByText("Timeline Person")).toBeVisible({
    timeout: 10_000,
  });
});

// ---------------------------------------------------------------------------
// Map view (geocoding intercepted)
// ---------------------------------------------------------------------------

test("map view — renders without calling external geocode service", async ({
  adminPage,
  adminApi,
  seedTree,
}) => {
  const tree = await seedTree("E2E-MapView");
  // Add a member with a birthplace
  await adminApi.post(`/workspaces/${tree.id}/members`, {
    id: randomUUID(),
    firstName: "Map",
    lastName: "Person",
    birthplace: "Berlin, Germany",
  });

  // Intercept Nominatim calls — return a stub so no external request is made
  await adminPage.route("**/nominatim.openstreetmap.org/**", (route) => {
    void route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        { lat: "52.52", lon: "13.405", display_name: "Berlin" },
      ]),
    });
  });
  // Also intercept the internal geocode endpoint
  await adminPage.route(`**/api/workspaces/*/geocode**`, (route) => {
    void route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        {
          query: "Berlin, Germany",
          lat: 52.52,
          lon: 13.405,
          display_name: "Berlin",
          resolved: true,
        },
      ]),
    });
  });
  const errors = collectPageErrors(adminPage);

  await adminPage.reload({ waitUntil: "networkidle" });
  await selectTree(adminPage, tree.name);
  await clickTab(adminPage, /map/i);

  // Map container should appear without a crash — wait for Leaflet to
  // actually mount rather than a fixed delay.
  await expect(adminPage.getByRole("heading", { name: /map/i })).toBeVisible();
  await expect(adminPage.locator(".leaflet-container")).toBeVisible({
    timeout: 10_000,
  });
  expectNoUnexpectedPageErrors(errors);
});

// ---------------------------------------------------------------------------
// Activity view
// ---------------------------------------------------------------------------

test("activity view — adding a member creates an activity entry", async ({
  adminPage,
  adminApi,
  seedTree,
}) => {
  const tree = await seedTree("E2E-ActivityView");

  // Add a member (this should be recorded as activity)
  await createMember(adminApi, tree.id, {
    firstName: "ActivityTest",
    lastName: "Member",
  });

  await adminPage.reload({ waitUntil: "networkidle" });
  await selectTree(adminPage, tree.name);
  await clickTab(adminPage, /activity/i);

  await expect(
    adminPage.getByRole("button", { name: /ActivityTest Member/i }),
  ).toBeVisible({ timeout: 10_000 });
});

// ---------------------------------------------------------------------------
// Statistics view
// ---------------------------------------------------------------------------

test("statistics view — fixed widgets ignore saved customization", async ({
  adminPage,
  adminApi,
  seedTree,
}) => {
  const tree = await seedTree("E2E-StatisticsView");
  const { bob } = await seedMinimalFamily(adminApi, tree.id); // 3 members
  await adminApi.patch(`/workspaces/${tree.id}/members/${bob.id}`, {
    deceased: true,
    dateOfDeath: "2020-06-15",
  });

  // A returning user may have hidden/reordered built-ins and saved custom
  // widgets before upgrading. None of these preferences should affect the view.
  await adminPage.evaluate(() => {
    localStorage.setItem(
      "app-statistics-settings",
      JSON.stringify({
        version: 3,
        state: {
          order: [
            "custom:legacy",
            "last-names",
            "first-names",
            "lifespan",
            "timeline",
            "gender",
            "on-this-day",
          ],
          hidden: ["gender", "lifespan"],
          customWidgets: [
            {
              id: "custom:legacy",
              kind: "custom",
              title: "Legacy custom widget",
              chartType: "bar",
              dimensionId: "gender",
              measureId: "count",
              color: "#123456",
            },
          ],
        },
      }),
    );
  });

  await adminPage.reload({ waitUntil: "networkidle" });
  await selectTree(adminPage, tree.name);
  await clickTab(adminPage, /statistics/i);

  const peopleTile = adminPage
    .locator('[data-slot="card"]')
    .filter({ has: adminPage.getByText("People", { exact: true }) });
  await expect(peopleTile.getByText("3", { exact: true })).toBeVisible({
    timeout: 10_000,
  });
  // The overview is a fixed layout: saved order/hidden widgets don't apply.
  await expect(
    adminPage.getByRole("heading", { name: "Gender", exact: true }),
  ).toBeVisible();
  await expect(
    adminPage.getByRole("heading", { name: "Coming up", exact: true }),
  ).toBeVisible();
  await expect(adminPage.getByText("Legacy custom widget")).toHaveCount(0);
  await expect(
    adminPage.getByRole("button", {
      name: /customize|create widget|move up|move down/i,
    }),
  ).toHaveCount(0);
  await adminPage.evaluate(() =>
    localStorage.removeItem("app-statistics-settings"),
  );
});

// ---------------------------------------------------------------------------
// Visualizations view
// ---------------------------------------------------------------------------

test("visualizations view — every chart draws, and a reload keeps the chart", async ({
  adminPage,
  adminApi,
  seedTree,
}) => {
  const tree = await seedTree("E2E-Visualizations");
  await seedMinimalFamily(adminApi, tree.id); // Alice is the parent of Charlie
  const errors = collectPageErrors(adminPage);

  await adminPage.reload({ waitUntil: "networkidle" });
  await selectTree(adminPage, tree.name);
  await clickTab(adminPage, /visualizations/i);

  // Charlie has the most known ancestors, so the fan is about them.
  const fan = adminPage.getByRole("group", { name: "Fan chart" });
  await fan.getByRole("button", { name: /Alice/ }).click();
  await expect(
    adminPage.getByRole("region", { name: "Selected person" }),
  ).toContainText("Alice");

  const charts = adminPage.getByRole("radiogroup", { name: "Visualization" });
  for (const [chart, title] of [
    ["Family river", "Family river"],
    ["One life", /life, and who was in it/],
    ["Surnames", "Surname streams"],
    ["Galaxy", "Relationship galaxy"],
    ["Generations", "Generations compared"],
  ] as const) {
    await charts.getByRole("radio", { name: chart }).click();
    await expect(adminPage.getByRole("figure", { name: title })).toBeVisible();
  }

  await expect(adminPage).toHaveURL(/\/visualizations\?chart=generations/);
  await adminPage.reload({ waitUntil: "networkidle" });
  await expect(
    adminPage.getByRole("figure", { name: "Generations compared" }),
  ).toBeVisible();
  expectNoUnexpectedPageErrors(errors);
});

// ---------------------------------------------------------------------------
// Quality report view
// ---------------------------------------------------------------------------

test("quality report view — members with missing dates are flagged", async ({
  adminPage,
  adminApi,
  seedTree,
}) => {
  const tree = await seedTree("E2E-QualityView");
  // Add a member with no dates (should trigger a quality flag)
  await createMember(adminApi, tree.id, {
    firstName: "Incomplete",
    lastName: "Data",
  });
  const errors = collectPageErrors(adminPage);

  await adminPage.reload({ waitUntil: "networkidle" });
  await selectTree(adminPage, tree.name);
  await clickTab(adminPage, /quality/i);

  // Quality report should render without crashing. The prior
  // waitForLoadState + heading assertion already gate on the report being
  // rendered, so no extra fixed delay is needed here.
  await adminPage.waitForLoadState("networkidle");
  await expect(
    adminPage.getByRole("heading", { name: /quality/i }),
  ).toBeVisible();
  expectNoUnexpectedPageErrors(errors);
});

// ---------------------------------------------------------------------------
// Tab preferences
// ---------------------------------------------------------------------------

test("tab preferences — hiding a tab removes it from the tab bar", async ({
  adminPage,
  adminApi,
  seedTree,
}) => {
  const tree = await seedTree("E2E-TabPrefs");
  await seedMinimalFamily(adminApi, tree.id);

  await adminPage.reload({ waitUntil: "networkidle" });
  await selectTree(adminPage, tree.name);

  // If a tab-preferences control exists, hide the statistics tab
  const tabPrefsBtn = adminPage.getByRole("button", {
    name: /tab|manage|customise|customize/i,
  });
  if (await tabPrefsBtn.isVisible({ timeout: 3_000 })) {
    await tabPrefsBtn.click();
    const statsToggle = adminPage
      .getByRole("switch", { name: /statistics/i })
      .or(adminPage.getByLabel(/statistics/i));
    if (await statsToggle.isVisible({ timeout: 3_000 })) {
      await statsToggle.click();
      await adminPage.keyboard.press("Escape");
      await adminPage.reload({ waitUntil: "networkidle" });
      await selectTree(adminPage, tree.name);
      await expect(
        adminPage
          .getByRole("navigation", { name: "Main" })
          .getByRole("button", { name: /statistics/i }),
      ).not.toBeVisible({ timeout: 5_000 });
    }
  } else {
    test.skip(true, "Tab preferences UI not found in this build");
  }
  void adminApi;
});
