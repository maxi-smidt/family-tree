import { globSync } from "glob";
import { readFileSync } from "node:fs";

// Components reach the API through a store. These still call it themselves;
// take an entry out once it is migrated instead of adding new ones.
const ALLOWED_COMPONENT_TRANSPORT = new Set([
  "src/components/admin/AdminAuditPanel.tsx",
  "src/components/admin/LegalVersionHistoryPanel.tsx",
  "src/components/admin/RelationTypesPanel.tsx",
  "src/components/settings/UserSettingsView.tsx",
  "src/components/view/database-management-view/dialog/MergeTreesDialog.tsx",
]);

const files = globSync("src/components/**/*.{ts,tsx}", {
  ignore: "**/*.test.*",
});
const callers = files.filter((file) => {
  const source = readFileSync(file, "utf8");
  const importsTransport =
    /from ["']@\/services\/(?:api|[A-Za-z]+Service)["']/.test(source);
  const isTypeOrErrorOnly = !/\b(?:api\.|[A-Za-z]+Service\.)/.test(source);
  return importsTransport && !isTypeOrErrorOnly;
});
const violations = callers.filter(
  (file) => !ALLOWED_COMPONENT_TRANSPORT.has(file),
);
const outdated = [...ALLOWED_COMPONENT_TRANSPORT].filter(
  (file) => !callers.includes(file),
);

if (violations.length > 0) {
  console.error("Component transport-boundary violations:");
  violations.forEach((file) => console.error(`  - ${file}`));
}
if (outdated.length > 0) {
  console.error("No longer needed in ALLOWED_COMPONENT_TRANSPORT:");
  outdated.forEach((file) => console.error(`  - ${file}`));
}
if (violations.length > 0 || outdated.length > 0) process.exit(1);

console.log("Transport boundary check passed.");
