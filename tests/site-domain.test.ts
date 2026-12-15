import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { PLUNKO_SITE_HOST, PLUNKO_SITE_URL } from "../shared/site";

// The web app moved to plunkoai.vercel.app (9 Dec 2026). The old address is retired (founder,
// 9 Dec: nobody uses the app yet), so it appears nowhere in the tree; git history keeps it.
const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

describe("the web app's domain", () => {
  it("every default points at plunkoai.vercel.app", () => {
    expect(PLUNKO_SITE_URL).toBe("https://plunkoai.vercel.app");
    expect(PLUNKO_SITE_HOST).toBe("plunkoai.vercel.app");
  });

  it("no file in the tree names the retired domain", () => {
    const old = ["kobby", "sigma"].join("-");
    const skip = new Set(["node_modules", ".git", "web-dist", "dist", ".expo", "android", "ios", ".vercel", ".turbo"]);
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
        if (skip.has(entry.name)) continue;
        const path = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(path);
        else if (statSync(join(root, path)).size < 2_000_000 && !/\.(png|jpe?g|gif|webp|ttf|otf|apk|aab|zip|ico)$/i.test(entry.name)) {
          read(path)
            .split("\n")
            .forEach((line, index) => {
              if (line.includes(old)) hits.push(`${path}:${index + 1}:${line}`);
            });
        }
      }
    };
    walk("");
    expect(hits).toEqual([]);
  });
});

