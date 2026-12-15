import { describe, expect, it } from "vitest";

import { JAR_AMOUNTS, JAR_DAYS, simulateJar, type Weather } from "../shared/jar";
import { BADGES, LESSONS, badgesFor, nextLessonId } from "../shared/lessons";

const weathers: Weather[] = ["sunny", "breezy", "stormy"];

describe("jar simulator", () => {
  it("reconciles jar = principal + fees + priceChange and hold = principal + holdPriceChange", () => {
    for (const w of weathers)
      for (const a of JAR_AMOUNTS)
        for (let day = 1; day <= JAR_DAYS; day++) {
          const d = simulateJar(w, a, day);
          expect(Math.abs(d.jarValue - (d.principal + d.fees + d.priceChange))).toBeLessThan(0.02);
          expect(Math.abs(d.holdValue - (d.principal + d.holdPriceChange))).toBeLessThan(0.02);
        }
  });

  it("fills from 40% to 90% without overflow", () => {
    expect(simulateJar("sunny", 100, 1).fill).toBeCloseTo(0.4);
    expect(simulateJar("sunny", 100, 30).fill).toBeCloseTo(0.9);
  });

  it("clamps out-of-range days", () => {
    expect(simulateJar("sunny", 100, 99).day).toBe(30);
    expect(simulateJar("sunny", 100, -3).day).toBe(1);
  });
});

describe("lessons", () => {
  it("numbers lessons in order, with bubbles of 18 words or fewer", () => {
    expect(LESSONS.length).toBeGreaterThanOrEqual(12);
    LESSONS.forEach((l, i) => expect(l.number).toBe(i + 1));
    for (const l of LESSONS) expect(l.bubble.split(/\s+/).length).toBeLessThanOrEqual(18);
  });

  it("opens with the saving track, USDC first, whose words say interest, never tips", () => {
    const save = LESSONS.filter((l) => l.track === "save");
    // Four beginner lessons came back after the stablecoin one (founder, 12 Dec 2026).
    expect(save).toHaveLength(9);
    expect(LESSONS.slice(0, 9)).toEqual(save);
    expect(save[0].id).toBe("what-stablecoin");
    expect(save[8].id).toBe("who-can-freeze");
    const text = JSON.stringify(save.slice(1));
    expect(text).not.toMatch(/\btips?\b|\bsafe\b|\bbest\b|14%/i);
  });

  it("recommends the next lesson and awards badges", () => {
    expect(nextLessonId([])).toBe(LESSONS[0].id);
    expect(nextLessonId(LESSONS.map((l) => l.id))).toBeNull();
    expect(badgesFor(LESSONS.map((l) => l.id))).toHaveLength(BADGES.length);
    expect(badgesFor([])).toEqual([]);
  });
});
