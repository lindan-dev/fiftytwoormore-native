// The streak card on Together (v1.1 design): flame, "N-week streak", longest streak and the
// yearly count, the x1/x2/x3 goal chips and one thin progress bar for the current tier.
// Coral is kept for the Log Now button only, so everything here is dark and warm grey.
import { View, Text, StyleSheet } from "react-native";
import { Flame } from "lucide-react-native";
import { startOfYear, endOfYear, parseISO } from "date-fns";
import { calculateStreaks, yearGoal } from "../lib/streaks";
import { colors } from "../theme/colors";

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
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.iconCircle}>
          <Flame size={28} color={colors.foreground} />
        </View>
        <View style={styles.texts}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>
            Longest {longestStreak} · {yearCount} of {goal} this year
          </Text>
        </View>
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
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${progressInTier * 100}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#fff",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 16 },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  texts: { flex: 1, minWidth: 0 },
  title: { fontSize: 22, fontWeight: "700", color: colors.foreground, letterSpacing: -0.3 },
  sub: { fontSize: 15, color: colors.mutedForeground, marginTop: 2 },
  chips: { flexDirection: "row", gap: 4, alignSelf: "flex-start" },
  chip: {
    minWidth: 28,
    height: 20,
    paddingHorizontal: 8,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: { fontSize: 11, fontWeight: "700" },
  chipDone: { backgroundColor: "#E5DCD5" },
  chipDoneText: { color: colors.mutedForeground, textDecorationLine: "line-through" },
  chipCurrent: { backgroundColor: colors.foreground },
  chipCurrentText: { color: "#fff" },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.background, overflow: "hidden", marginTop: 16 },
  fill: { height: "100%", backgroundColor: colors.foreground, borderRadius: 4 },
});
