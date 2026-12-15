import type { SourceRef } from "../../shared/kobby";

function readTime(source: SourceRef): number {
  const time = source.fetchedAt ? Date.parse(source.fetchedAt) : Number.NaN;
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}

/**
 * One row per source label, keeping the most recent read. A screen merges sources from
 * several reads, and the same provider listed three times reads as three independent checks.
 */
export function dedupeSourcesByLabel(sources: SourceRef[]): SourceRef[] {
  const byLabel = new Map<string, SourceRef>();
  for (const source of sources) {
    const existing = byLabel.get(source.label);
    if (!existing || readTime(source) > readTime(existing)) {
      // Map keeps the first insertion position, so the order of first appearance survives.
      byLabel.set(source.label, source);
    }
  }
  return Array.from(byLabel.values());
}
