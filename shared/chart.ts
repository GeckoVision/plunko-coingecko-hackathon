// The chart's geometry, pure so it can be tested without React: n lines on one scale, each its own
// path, so the profile chart draws three lines and the backtest draws the plan and its comparison.
// components/kobby/price-chart.tsx only turns these into SVG.

export interface ChartSeries {
  /** A stable id; the SVG gradient id is built from it and the chart's own id, so two charts never share one. */
  id: string;
  values: number[];
  /** What the legend and a screen reader call this line. */
  label: string;
  color?: string;
  /** A dash pattern ("6 5"), for a line told apart by more than its colour. */
  dash?: string;
  /** Fill the area under this line. Only the first series that asks for it is filled. */
  fill?: boolean;
  /** Draw the end dot. */
  endDot?: boolean;
  /** A thicker stroke for the line the screen is about. */
  emphasis?: boolean;
}

export interface ChartPoint {
  x: number;
  y: number;
}

export interface ChartGeometry {
  min: number;
  max: number;
  lines: { id: string; points: ChartPoint[]; d: string }[];
}

/** One scale across every series, so lines compare honestly; a flat chart gets a span of 1. */
export function chartGeometry(series: readonly Pick<ChartSeries, "id" | "values">[], width: number, height: number, padding: number): ChartGeometry {
  const usable = series.filter((s) => s.values.length > 0 && s.values.every(Number.isFinite));
  const all = usable.flatMap((s) => s.values);
  const min = all.length ? Math.min(...all) : 0;
  const max = all.length ? Math.max(...all) : 0;
  const span = max - min || 1;
  const lines = usable.map((s) => {
    const values = s.values.length > 1 ? s.values : [s.values[0], s.values[0]];
    const points = values.map((value, index) => ({
      x: padding + (index / Math.max(1, values.length - 1)) * (width - padding * 2),
      y: height - padding - ((value - min) / span) * (height - padding * 2),
    }));
    return { id: s.id, points, d: points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ") };
  });
  return { min, max, lines };
}

/** A gradient id unique to one chart and one series (React's useId holds colons, which SVG url() refs dislike). */
export function gradientId(chartId: string, seriesId: string): string {
  return `fill-${chartId.replace(/[^A-Za-z0-9_-]/g, "")}-${seriesId.replace(/[^A-Za-z0-9_-]/g, "")}`;
}

/**
 * The words above a chart around its first line's low and high: "Plan low $990". Collected as
 * en.home.chartRange, so Portuguese and Spanish never show the English "low" and "high".
 */
export const CHART_RANGE_COPY = {
  low: (label: string, value: string) => `${label} low ${value}`,
  high: (label: string, value: string) => `${label} high ${value}`,
} as const;
