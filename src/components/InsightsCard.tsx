// The Insights card: Week, Month and Year with the change against the previous period, and the
// consistency score as the bar. Same shape as the Together and Map cards.
import { View, Text, StyleSheet } from "react-native";
import { BarChart3 } from "lucide-react-native";
import { useMemo } from "react";
import { startOfWeek, startOfMonth, startOfYear, subWeeks, subMonths, subYears, isWithinInterval, format } from "date-fns";
import { colors } from "../theme/colors";
import TabCard from "./TabCard";

type A = { activity_date: string };

export function consistencyScoreFor(activities: A[]): number {
  const now = new Date();
  const weekCounts = new Map<string, number>();
  for (let i = 0; i < 8; i++) {
    weekCounts.set(format(startOfWeek(subWeeks(now, i), { weekStartsOn: 1 }), "yyyy-MM-dd"), 0);
  }
  activities.forEach((a) => {
    const key = format(startOfWeek(new Date(a.activity_date), { weekStartsOn: 1 }), "yyyy-MM-dd");
    if (weekCounts.has(key)) weekCounts.set(key, (weekCounts.get(key) || 0) + 1);
  });
  let score = 0;
  weekCounts.forEach((count) => {
    if (count >= 1) score += 12;
    if (count >= 2) score += 2;
  });
  return Math.min(score, 100);
}

function periodStats(activities: A[], period: "week" | "month" | "year") {
  const now = new Date();
  const currentStart =
    period === "week" ? startOfWeek(now, { weekStartsOn: 1 }) : period === "month" ? startOfMonth(now) : startOfYear(now);
  const previousStart = period === "week" ? subWeeks(currentStart, 1) : period === "month" ? subMonths(currentStart, 1) : subYears(currentStart, 1);
  const cur = activities.filter((a) => isWithinInterval(new Date(a.activity_date), { start: currentStart, end: now })).length;
  const prev = activities.filter((a) => isWithinInterval(new Date(a.activity_date), { start: previousStart, end: currentStart })).length;
  return { count: cur, diff: cur - prev };
}

function Stat({ label, count, diff }: { label: string; count: number; diff: number }) {
  const color = diff > 0 ? "#2F7D57" : diff < 0 ? "#B0443A" : colors.mutedForeground;
  const arrow = diff > 0 ? "↗" : diff < 0 ? "↘" : "→";
  return (
    <View style={styles.stat}>
      <Text style={styles.label} numberOfLines={1}>{label}</Text>
      <Text style={styles.number} numberOfLines={1}>{count}</Text>
      <Text style={[styles.diff, { color }]} numberOfLines={1}>
        {arrow} {diff > 0 ? "+" : ""}{diff}
      </Text>
    </View>
  );
}

export default function InsightsCard({ activities }: { activities: A[] }) {
  const { week, month, year, score } = useMemo(
    () => ({
      week: periodStats(activities, "week"),
      month: periodStats(activities, "month"),
      year: periodStats(activities, "year"),
      score: consistencyScoreFor(activities),
    }),
    [activities],
  );
  return (
    <TabCard
      icon={BarChart3}
      footer={
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${score}%` }]} />
        </View>
      }
    >
      <View style={styles.row}>
        <Stat label="Week" count={week.count} diff={week.diff} />
        <Stat label="Month" count={month.count} diff={month.diff} />
        <Stat label="Year" count={year.count} diff={year.diff} />
      </View>
    </TabCard>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 6 },
  stat: { flex: 1, minWidth: 0 },
  label: { fontSize: 12, color: colors.mutedForeground },
  number: { fontSize: 28, fontWeight: "700", color: colors.foreground, letterSpacing: -0.6, lineHeight: 32 },
  diff: { fontSize: 12, fontWeight: "600" },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.background, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: colors.foreground, borderRadius: 4 },
});
