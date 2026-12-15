#!/usr/bin/env node
// Raises the app version before a store build. versionCode always goes up by one (the dApp Store
// and Google Play refuse an update whose versionCode is not higher); versionName follows the part
// you name. app-version.json is the one source; package.json's version is kept equal to it.
//
//   pnpm release:bump            1.0.1 (2) -> 1.0.2 (3)
//   pnpm release:bump minor      1.0.1 (2) -> 1.1.0 (3)
//   pnpm release:bump major      1.0.1 (2) -> 2.0.0 (3)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The next version for `part`; pure, so the tests can call it. */
export function nextVersion(current, part = "patch") {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(current.version);
  if (!match) throw new Error(`app-version.json: "${current.version}" is not x.y.z.`);
  if (!Number.isInteger(current.versionCode) || current.versionCode < 1) {
    throw new Error("app-version.json: versionCode must be a whole number of 1 or more.");
  }
  let [major, minor, patch] = match.slice(1).map(Number);
  if (part === "major") [major, minor, patch] = [major + 1, 0, 0];
  else if (part === "minor") [minor, patch] = [minor + 1, 0];
  else if (part === "patch") patch += 1;
  else throw new Error(`Unknown part "${part}". Use patch, minor or major.`);
  return { version: `${major}.${minor}.${patch}`, versionCode: current.versionCode + 1 };
}

function main() {
  const part = process.argv[2] ?? "patch";
  const versionPath = join(root, "app-version.json");
  const current = JSON.parse(readFileSync(versionPath, "utf8"));
  const next = nextVersion(current, part);
  writeFileSync(versionPath, `${JSON.stringify(next, null, 2)}\n`);

  const pkgPath = join(root, "package.json");
  const pkgText = readFileSync(pkgPath, "utf8");
  const updated = pkgText.replace(/("version":\s*)"[^"]*"/, `$1"${next.version}"`);
  if (updated === pkgText && !pkgText.includes(`"version": "${next.version}"`)) {
    throw new Error("package.json has no version field to update.");
  }
  writeFileSync(pkgPath, updated);
  console.log(`${current.version} (${current.versionCode}) -> ${next.version} (${next.versionCode})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
