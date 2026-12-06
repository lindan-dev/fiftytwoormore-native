// The Together card (v1.1 design): flame, "N-week streak", longest streak and the yearly count on
// two lines that never wrap, the x1/x2/x3 goal chips and one thin progress bar for the current tier.
import { View, Text, StyleSheet } from "react-native";
import { Flame } from "lucide-react-native";
import { startOfYear, endOfYear, parseISO } from "date-fns";
import { calculateStreaks, yearGoal } from "../lib/streaks";
import { colors } from "../theme/colors";
import TabCard from "./TabCard";

export default function StreakCard({ activities }: { activities: { activity_date: string }[] }) {
  const now = new Date();
  const yearStart = startOfYear(now);
  const yearEnd = endOfYear(now);
  const yearCount = activities.filter((a) => {
    const d = parseISO(a.activity_date);
    return d >= yearStart && d <= yearEnd;
  }).length;

  const { currentStreak, longestStreak } = calculateStreaks(activities);
  const { goal, multiplier, completedTiers, progressInTier } = yearGoal(yearCount);

  const title = currentStreak > 0 ? `${currentStreak}-week streak` : "No streak right now";

  return (
    <TabCard
      icon={Flame}
      footer={
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${progressInTier * 100}%` }]} />
        </View>
      }
    >
      <View style={styles.titleRow}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.chips}>
          {Array.from({ length: completedTiers }).map((_, i) => (
            <View key={i} style={[styles.chip, styles.chipDone]}>
              <Text style={[styles.chipText, styles.chipDoneText]}>x{i + 1}</Text>
            </View>
          ))}
          <View style={[styles.chip, styles.chipCurrent]}>
            <Text style={[styles.chipText, styles.chipCurrentText]}>x{multiplier}</Text>
          </View>
        </View>
      </View>
      <Text style={styles.sub} numberOfLines={1}>
        Longest {longestStreak}
      </Text>
      <Text style={styles.sub} numberOfLines={1}>
        {yearCount} of {goal} this year
      </Text>
    </TabCard>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { flexShrink: 1, fontSize: 20, fontWeight: "700", color: colors.foreground, letterSpacing: -0.3 },
  sub: { fontSize: 14, color: colors.mutedForeground, marginTop: 1 },
  chips: { flexDirection: "row", gap: 4 },
  chip: { minWidth: 28, height: 20, paddingHorizontal: 8, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  chipText: { fontSize: 11, fontWeight: "700" },
  chipDone: { backgroundColor: "#E5DCD5" },
  chipDoneText: { color: colors.mutedForeground, textDecorationLine: "line-through" },
  chipCurrent: { backgroundColor: colors.foreground },
  chipCurrentText: { color: "#fff" },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.background, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: colors.foreground, borderRadius: 4 },
});
