import { execSync } from "node:child_process";

const ALLOWED_LICENSES = new Set([
  "MIT",
  "Apache-2.0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "CC-BY-4.0",
  "Unlicense",
  "Python-2.0",
  "MPL-2.0",
  "(MIT OR CC0-1.0)",
  "(MIT OR Apache-2.0)",
  "(Apache-2.0 OR MIT)",
  "(BSD-2-Clause OR MIT OR Apache-2.0)",
  "(ISC OR MIT)",
  "(MIT AND Zlib)",
  "(WTFPL OR MIT)",
  "MIT OR Apache-2.0",
  "BSD-3-Clause OR MIT",
]);

function isLicenseAllowed(license) {
  if (!license || typeof license !== "string") {
    return false;
  }
  const normalized = license.trim();
  if (ALLOWED_LICENSES.has(normalized)) {
    return true;
  }
  // Allow simple OR expressions when at least one branch is in ALLOWED_LICENSES
  const stripped = normalized.replace(/^\(|\)$/g, "");
  if (stripped.includes(" OR ")) {
    return stripped.split(" OR ").some((part) => ALLOWED_LICENSES.has(part.trim()));
  }
  return false;
}

const raw = execSync("pnpm licenses list --json", {
  encoding: "utf8",
  maxBuffer: 20 * 1024 * 1024,
});
const parsed = JSON.parse(raw);

const violations = [];
let totalPackages = 0;

for (const [license, entries] of Object.entries(parsed)) {
  const count = Array.isArray(entries) ? entries.length : 0;
  totalPackages += count;
  if (!isLicenseAllowed(license)) {
    for (const entry of entries) {
      violations.push({ name: entry.name, versions: entry.versions, license });
    }
  }
}

if (violations.length > 0) {
  console.error("Disallowed dependency licenses found:");
  for (const v of violations) {
    console.error(`  - ${v.name}@${(v.versions ?? []).join(",")}: ${v.license}`);
  }
  process.exit(1);
}

console.log(
  `License check passed: ${totalPackages} packages verified across ${Object.keys(parsed).length} license categories.`,
);
