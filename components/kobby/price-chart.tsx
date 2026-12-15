import { useId } from "react";
import { Text, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Line, Path, Stop } from "react-native-svg";

import { CHART_RANGE_COPY, chartGeometry, gradientId, type ChartSeries } from "@/shared/chart";

import { K } from "./ui";

export type { ChartSeries };

/**
 * A line chart of n series on one scale (shared/chart.ts does the geometry). `values` alone is one
 * filled line, the old single-line chart; `series` draws several, each with its own colour and dash
 * and, when filled, a gradient whose id is unique to this chart, so two charts on one screen never
 * paint each other's fill.
 */
export function PriceChart({
  values,
  series,
  height = 150,
  color = K.accent,
  showGrid = true,
  label = "Real daily closing price chart",
  marker,
  startLabel,
  midLabel,
  endLabel,
  formatValue,
  rangeLabel = "Plan",
  rangeWords = CHART_RANGE_COPY,
}: {
  /** One line, filled: the shorthand for a single series. Ignored when `series` is given. */
  values?: number[];
  /** Several lines on the same scale. The first is the one the high and low describe. */
  series?: ChartSeries[];
  /** Dates under the left end, the middle and the right end of the line (a three-tick date axis). */
  startLabel?: string;
  midLabel?: string;
  endLabel?: string;
  /** Formats the first line's own high and low, printed above the chart. */
  formatValue?: (value: number) => string;
  /** The word before "low" and "high": "Plan low $990". */
  rangeLabel?: string;
  /** "low" and "high" in the screen's language (t.copy.home.chartRange); English without it. */
  rangeWords?: { low: (label: string, value: string) => string; high: (label: string, value: string) => string };
  height?: number;
  color?: string;
  showGrid?: boolean;
  /** What a screen reader hears: say what the lines are and over which days. */
  label?: string;
  /** Index of a point on the first line to ring (the worst moment in a replay). */
  marker?: number | null;
}) {
  const chartId = useId();
  const width = 320;
  const padding = 10;
  const lines: ChartSeries[] = series && series.length > 0 ? series : [{ id: "main", values: values ?? [], label, color, fill: true, endDot: true, emphasis: true }];
  const geometry = chartGeometry(lines, width, height, padding);
  const first = lines[0]?.values ?? [];
  const firstHigh = first.length ? Math.max(...first) : 0;
  const firstLow = first.length ? Math.min(...first) : 0;
  const filled = lines.find((s) => s.fill);
  const filledLine = filled ? geometry.lines.find((l) => l.id === filled.id) : undefined;
  const firstLine = geometry.lines[0];
  const ringed = marker === null || marker === undefined || !firstLine ? null : firstLine.points[marker];

  const chart = (
    <View style={{ width: "100%", height }} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <Defs>
          {filled ? (
            <LinearGradient id={gradientId(chartId, filled.id)} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={filled.color ?? color} stopOpacity="0.24" />
              <Stop offset="1" stopColor={filled.color ?? color} stopOpacity="0.01" />
            </LinearGradient>
          ) : null}
        </Defs>
        {showGrid
          ? [0.25, 0.5, 0.75].map((fraction) => (
              <Line
                key={fraction}
                x1={padding}
                x2={width - padding}
                y1={padding + fraction * (height - padding * 2)}
                y2={padding + fraction * (height - padding * 2)}
                stroke={K.border}
                strokeWidth={1}
                strokeDasharray="3 5"
              />
            ))
          : null}
        {filled && filledLine && filledLine.points.length > 0 ? (
          <Path
            d={`${filledLine.d} L${filledLine.points[filledLine.points.length - 1].x},${height - padding} L${filledLine.points[0].x},${height - padding} Z`}
            fill={`url(#${gradientId(chartId, filled.id)})`}
          />
        ) : null}
        {/* Drawn last-to-first, so the first (the line the screen is about) sits on top. */}
        {[...lines].reverse().map((s) => {
          const line = geometry.lines.find((l) => l.id === s.id);
          if (!line) return null;
          const stroke = s.color ?? color;
          return (
            <Path key={s.id} d={line.d} fill="none" stroke={stroke} strokeWidth={s.emphasis ? 2.8 : 2} strokeDasharray={s.dash} strokeLinecap="round" strokeLinejoin="round" />
          );
        })}
        {ringed ? <Circle cx={ringed.x} cy={ringed.y} r={7} fill="none" stroke={K.watch} strokeWidth={2.5} /> : null}
        {lines.map((s) => {
          const line = geometry.lines.find((l) => l.id === s.id);
          const end = line?.points[line.points.length - 1];
          return s.endDot && end ? <Circle key={`${s.id}-end`} cx={end.x} cy={end.y} r={4.5} fill={K.surface} stroke={s.color ?? color} strokeWidth={2.5} /> : null;
        })}
      </Svg>
    </View>
  );

  if (!startLabel && !midLabel && !endLabel && !formatValue) return chart;
  return (
    <View>
      {formatValue ? (
        <View className="mb-1 flex-row justify-between" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text className="font-sans text-xs text-muted">
            {rangeWords.low(rangeLabel, formatValue(firstLow))}
          </Text>
          <Text className="font-sans text-xs text-muted">
            {rangeWords.high(rangeLabel, formatValue(firstHigh))}
          </Text>
        </View>
      ) : null}
      {chart}
      <View className="mt-1 flex-row justify-between" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text className="font-sans text-xs text-muted">{startLabel}</Text>
        {midLabel ? <Text className="font-sans text-xs text-muted">{midLabel}</Text> : null}
        <Text className="font-sans text-xs text-muted">{endLabel}</Text>
      </View>
    </View>
  );
}

/** The legend under a chart: a short swatch (solid or dashed) next to each line's name. */
export function ChartLegend({ series }: { series: readonly Pick<ChartSeries, "id" | "label" | "color" | "dash">[] }) {
  return (
    <View className="mt-2 flex-row flex-wrap gap-x-4 gap-y-1">
      {series.map((s) => (
        <View key={s.id} className="flex-row items-center gap-1.5">
          {s.dash ? (
            <View style={{ width: 16, height: 0, borderTopWidth: 2, borderStyle: "dashed", borderColor: s.color ?? K.accent }} />
          ) : (
            <View style={{ width: 16, height: 3, borderRadius: 2, backgroundColor: s.color ?? K.accent }} />
          )}
          <Text className="font-sans text-xs text-muted">{s.label}</Text>
        </View>
      ))}
    </View>
  );
}
