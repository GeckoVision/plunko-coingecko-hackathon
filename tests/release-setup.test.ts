import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { nextVersion } from "../scripts/release-bump.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const version = JSON.parse(read("app-version.json")) as { version: string; versionCode: number };

describe("the app version", () => {
  it("lives in app-version.json and nowhere else", () => {
    expect(version.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(Number.isInteger(version.versionCode)).toBe(true);
    // Builds 1 went out before this file existed, so every store build from now on is above 1.
    expect(version.versionCode).toBeGreaterThan(1);
    const config = read("app.config.ts");
    expect(config).toMatch(/import appVersion from "\.\/app-version\.json";/);
    expect(config).toMatch(/version: appVersion\.version,/);
    expect(config).toMatch(/versionCode: appVersion\.versionCode,/);
    expect(config).not.toMatch(/version: "\d/);
  });

  it("keeps package.json's version equal to it", () => {
    expect((JSON.parse(read("package.json")) as { version: string }).version).toBe(version.version);
  });

  it("always raises the versionCode by one", () => {
    expect(nextVersion({ version: "1.0.1", versionCode: 2 })).toEqual({ version: "1.0.2", versionCode: 3 });
    expect(nextVersion({ version: "1.0.1", versionCode: 2 }, "minor")).toEqual({ version: "1.1.0", versionCode: 3 });
    expect(nextVersion({ version: "1.4.9", versionCode: 40 }, "major")).toEqual({ version: "2.0.0", versionCode: 41 });
  });

  it("refuses a version or part it cannot read", () => {
    expect(() => nextVersion({ version: "1.0", versionCode: 2 })).toThrow();
    expect(() => nextVersion({ version: "1.0.1", versionCode: 0 })).toThrow();
    expect(() => nextVersion({ version: "1.0.1", versionCode: 2 }, "huge")).toThrow();
  });
});

describe("the dApp Store build profile", () => {
  it("has a dappstore profile that builds an APK against the production API", () => {
    const eas = JSON.parse(read("eas.json")) as { build: Record<string, { android?: { buildType?: string }; env?: Record<string, string> }> };
    const profile = eas.build.dappstore;
    expect(profile.android?.buildType).toBe("apk");
    expect(profile.env?.EXPO_PUBLIC_API_BASE_URL).toBe("https://plunkoai.vercel.app");
    expect(eas.build.production.android?.buildType).toBe("app-bundle");
  });

  it("keeps APKs, bundles and publisher keypairs out of git", () => {
    const ignore = read(".gitignore");
    for (const line of ["*.apk", "*.aab", "dapp-store/*.json", "*.jks"]) expect(ignore).toContain(line);
  });
});

describe("over-the-air updates", () => {
  it("only reach an APK built from the same app version", () => {
    const config = read("app.config.ts");
    expect(config).toMatch(/runtimeVersion: \{ policy: "appVersion" \}/);
    expect(config).toMatch(/url: `https:\/\/u\.expo\.dev\/\$\{publicRuntime\.eas\.projectId\}`/);
    const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string>; scripts: Record<string, string> };
    expect(pkg.dependencies["expo-updates"]).toBeDefined();
    expect(pkg.scripts["update:preview"]).toMatch(/--channel preview/);
  });

  it("gives every build profile a channel, and test builds never read production updates", () => {
    const eas = JSON.parse(read("eas.json")) as { build: Record<string, { channel?: string }> };
    expect(eas.build.preview.channel).toBe("preview");
    expect(eas.build.development.channel).toBe("development");
    expect(eas.build.dappstore.channel).toBe("production");
    expect(eas.build.production.channel).toBe("production");
  });
});
