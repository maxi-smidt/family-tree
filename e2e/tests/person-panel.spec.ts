/** A person opens in one panel, on top of whichever page the user is on. */
import { randomUUID } from "crypto";
import { expect, test } from "../fixtures";
import { createMember } from "../fixtures/seed";
import { openView, selectTree } from "../fixtures/ui";

test("a person opens over the current page and closes back to it", async ({
  adminPage: page,
  adminApi,
  seedTree,
}) => {
  const tree = await seedTree(`Panel-${randomUUID().slice(0, 8)}`);
  const hans = await createMember(adminApi, tree.id, {
    firstName: "Hans",
    lastName: "Hofer",
    dateOfDeath: "1961-04-02",
  });
  await page.reload();
  await selectTree(page, tree.name);
  const panel = page.locator('[data-slot="sheet-content"]');
  const at = (path: string, member?: string) => (url: URL) =>
    url.pathname === `/w/${tree.id}/${path}` &&
    url.searchParams.get("member") === (member ?? null);

  // From the list, including editing.
  await openView(page, "People");
  await page.getByRole("button", { name: "Hans Hofer", exact: true }).click();
  await expect(
    panel.getByRole("heading", { name: "Hans Hofer" }),
  ).toBeVisible();
  await expect(page).toHaveURL(at("list", hans.id));
  await panel.getByRole("button", { name: "Edit", exact: true }).click();
  await panel.getByLabel("First name", { exact: true }).fill("Johann");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(at("list"));
  await expect(
    page.getByRole("button", { name: "Johann Hofer", exact: true }),
  ).toBeVisible();

  // From the timeline; the browser's Back button closes it too.
  await openView(page, "Timeline");
  await page.getByRole("button", { name: "Johann Hofer died" }).click();
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(at("timeline", hans.id));
  await page.reload();
  await expect(
    panel.getByRole("heading", { name: "Johann Hofer" }),
  ).toBeVisible();
  await page.goBack();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(at("timeline"));

  // On purpose, to the person's place in the tree.
  await page.getByRole("button", { name: "Johann Hofer died" }).click();
  await panel.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Show in tree" }).click();
  await expect(panel).toHaveCount(0);
  await expect(
    page.locator(`.react-flow__node[data-id="${hans.id}"]`),
  ).toBeInViewport();
  // The name on the card opens the same panel.
  await page
    .locator(`.react-flow__node[data-id="${hans.id}"]`)
    .getByRole("button", { name: "Johann Hofer", exact: true })
    .click();
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(at("tree", hans.id));
});
