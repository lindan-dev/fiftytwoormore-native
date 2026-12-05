// "Plan a moment" (BACKLOG.md Ticket 18): pick a day for a moment together. The partner can
// only confirm. Each person controls their own plans (change day, remove, "it happened").
// Only the calendar week; from Saturday next week opens. Every rule is enforced in the
// database (migration 0007), so this component only presents what moments_state() returns.
//
// Mounted by HomeScreen only when the flag `planned_moments` is on for this user, and it
// renders nothing if the server says the feature is off, there is no couple, or the state
// can't be loaded. There is no free text anywhere: a plan is just a day. Analytics events
// carry no dates and no names. A plan whose day has passed simply stops being shown: nothing
// here says "missed".
import { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, Pressable, ScrollView, Alert, AppState, StyleSheet } from "react-native";
import { CalendarDays, Check } from "lucide-react-native";
import { supabase } from "../integrations/supabase/client";
import { invokeFunction } from "../lib/supabaseFunctions";
import { reportError } from "../lib/monitoring";
import { useAnalytics } from "../hooks/useAnalytics";
import {
  dayLabel,
  dayLabelLong,
  dayOptions,
  momentErrorKind,
  type DayOption,
  type MomentItem,
  type MomentsState,
} from "../lib/plannedMoments";
import { colors, radius, spacing } from "../theme/colors";

interface PlannedMomentsProps {
  /** Bump to reload (pull-to-refresh on the home screen). */
  refreshToken: number;
  /** Bump when a notification about a plan was tapped. */
  focusToken: number;
  /** "It happened": the home screen opens the log dialog for this plan and completes it once the moment is logged. */
  onItHappened: (moment: MomentItem) => void;
}

export default function PlannedMoments({ refreshToken, focusToken, onItHappened }: PlannedMomentsProps) {
  const { track } = useAnalytics();
  const [state, setState] = useState<MomentsState | null>(null);
  const [busy, setBusy] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("moments_state");
    if (error) {
      // Keep whatever we last showed; just report real server problems.
      reportError(error, { flow: "moments_state" });
      return;
    }
    setState(data as unknown as MomentsState);
  }, []);

  useEffect(() => {
    load();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") load();
    });
    return () => subscription.remove();
  }, [load]);

  useEffect(() => {
    if (refreshToken > 0) load();
  }, [refreshToken, load]);

  useEffect(() => {
    if (focusToken > 0) load();
  }, [focusToken, load]);

  const fail = async (error: { message?: string }, flow: string) => {
    const kind = momentErrorKind(error.message);
    if (kind === "limit") {
      Alert.alert("That's three for this week", "Keeping it to three leaves room for the unplanned ones too.");
    } else if (kind === "taken") {
      Alert.alert("Already planned", "You already have something planned that day.");
    } else if (kind === "date" || kind === "gone") {
      Alert.alert("That one has changed", "The card has been refreshed.");
    } else if (kind === "other") {
      reportError(error, { flow });
      Alert.alert("Couldn't save", "Please try again.");
      return;
    }
    // disabled / changed: show what the server says now.
    await load();
  };

  /** Runs one action at a time, so a double tap can't send two. */
  const run = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const tell = (momentId: string, kind: "planned" | "confirmed") => {
    // The function re-checks everything itself and sends at most one push per plan.
    invokeFunction("notify-partner-planned", { body: { moment_id: momentId, kind } }).catch(() => {});
  };

  const plan = (date: string) =>
    run(async () => {
      const { data, error } = await supabase.rpc("plan_moment", { p_date: date });
      if (error) return fail(error, "plan_moment");
      track("moment_planned", {});
      await load();
      const id = (data as unknown as { id?: string } | null)?.id;
      if (id) tell(id, "planned");
    });

  const move = (m: MomentItem, date: string) =>
    run(async () => {
      const { data, error } = await supabase.rpc("move_moment", { p_id: m.id, p_date: date });
      setMovingId(null);
      if (error) return fail(error, "move_moment");
      const changed = (data as unknown as { changed?: boolean } | null)?.changed;
      if (changed) {
        track("moment_moved", {});
        tell(m.id, "planned");
      }
      await load();
    });

  const confirm = (m: MomentItem) =>
    run(async () => {
      const { data, error } = await supabase.rpc("confirm_moment", { p_id: m.id });
      if (error) return fail(error, "confirm_moment");
      const changed = (data as unknown as { changed?: boolean } | null)?.changed;
      if (changed) {
        track("moment_confirmed", {});
        tell(m.id, "confirmed");
      }
      await load();
    });

  const askRemove = (m: MomentItem, today: string) =>
    Alert.alert("Remove this plan?", `${dayLabel(m.date, today)} will be cleared. Your partner isn't notified.`, [
      { text: "Keep it", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () =>
          run(async () => {
            const { error } = await supabase.rpc("remove_moment", { p_id: m.id });
            if (error) return fail(error, "remove_moment");
            track("moment_removed", {});
            await load();
          }),
      },
    ]);

  if (!state || !state.enabled || !state.has_couple || !state.today) return null;

  const today = state.today;
  const mine = state.mine ?? [];
  const theirs = state.partner ?? [];
  const partnerLabel = state.partner_name || "Your partner";
  const moving = mine.find((m) => m.id === movingId) ?? null;
  const options = dayOptions(state, moving);
  const pickable = options.filter((o) => !o.taken && !o.full);
  const firstNextWeekDate = options.find((o) => o.week === "next")?.date;

  const renderChip = (o: DayOption) => {
    const disabled = busy || o.taken || o.full;
    return (
      <Pressable
        key={o.date}
        accessibilityRole="button"
        accessibilityLabel={`${moving ? "Move to" : "Plan"} ${dayLabelLong(o.date)}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => (moving ? move(moving, o.date) : plan(o.date))}
        style={[styles.chip, o.date === today && styles.chipToday, (o.taken || o.full) && styles.chipDisabled]}
      >
        <Text style={styles.chipWeekday}>{o.weekday}</Text>
        <Text style={styles.chipDay}>{o.dayOfMonth}</Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <CalendarDays size={16} color={colors.primary} />
        <Text style={styles.label}>PLAN A MOMENT</Text>
      </View>

      {mine.length === 0 && theirs.length === 0 && (
        <Text style={styles.title}>Pick a day to make time for each other.</Text>
      )}

      {theirs.map((m) => (
        <View key={m.id} style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{dayLabel(m.date, today)}</Text>
            <Text style={styles.caption}>
              {m.completed
                ? `${partnerLabel} · done`
                : m.confirmed
                  ? `${partnerLabel} planned · confirmed`
                  : `${partnerLabel} planned something`}
            </Text>
          </View>
          {m.completed || m.confirmed ? (
            <View style={styles.doneBadge} accessibilityLabel={m.completed ? "Done" : "Confirmed"}>
              <Check size={14} color={colors.foreground} />
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Sounds good, ${dayLabelLong(m.date)}`}
              disabled={busy}
              onPress={() => confirm(m)}
              style={styles.smallPrimary}
            >
              <Text style={styles.smallPrimaryText}>Sounds good</Text>
            </Pressable>
          )}
        </View>
      ))}

      {mine.map((m) => (
        <View key={m.id} style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{dayLabel(m.date, today)}</Text>
            <Text style={styles.caption}>
              {m.completed ? "You · done" : m.confirmed ? `You planned · ${partnerLabel} confirmed` : "You planned"}
            </Text>
          </View>
          {m.completed ? (
            <View style={styles.doneBadge} accessibilityLabel="Done">
              <Check size={14} color={colors.foreground} />
            </View>
          ) : (
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => onItHappened(m)} style={styles.smallPrimary}>
                <Text style={styles.smallPrimaryText}>It happened</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Change day for ${dayLabelLong(m.date)}`}
                disabled={busy}
                onPress={() => setMovingId(movingId === m.id ? null : m.id)}
                style={styles.smallOutline}
              >
                <Text style={styles.smallOutlineText}>{movingId === m.id ? "Cancel" : "Change day"}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove plan for ${dayLabelLong(m.date)}`}
                disabled={busy}
                onPress={() => askRemove(m, today)}
                style={styles.linkButton}
              >
                <Text style={styles.linkText}>Remove</Text>
              </Pressable>
            </View>
          )}
        </View>
      ))}

      {moving ? (
        <Text style={styles.caption}>Move it to which day?</Text>
      ) : pickable.length === 0 ? (
        <Text style={styles.caption}>
          {options.every((o) => o.taken || o.full) && mine.length > 0 ? "That's all planned for now." : ""}
        </Text>
      ) : mine.length > 0 ? (
        <Text style={styles.caption}>Add another day</Text>
      ) : null}

      {(moving ? options.some((o) => !o.taken && !o.full) : pickable.length > 0) && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {options.map((o) => (
            <View key={o.date} style={styles.chipWrap}>
              {o.date === firstNextWeekDate && <Text style={styles.nextWeek}>Next week</Text>}
              {renderChip(o)}
            </View>
          ))}
        </ScrollView>
      )}

      {mine.length === 0 && theirs.length === 0 && (
        <Text style={styles.caption}>One tap plans it. Your partner can confirm, and that's all.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.primary + "33",
    padding: spacing.md,
    gap: spacing.sm,
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  label: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, color: colors.primary },
  title: { fontSize: 17, fontWeight: "700", color: colors.foreground },
  caption: { fontSize: 12, color: colors.mutedForeground },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    backgroundColor: colors.muted,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  rowText: { flexShrink: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: "700", color: colors.foreground },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.xs, flexWrap: "wrap", justifyContent: "flex-end", flexShrink: 1 },
  smallPrimary: {
    backgroundColor: colors.primary,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    minHeight: 36,
    justifyContent: "center",
  },
  smallPrimaryText: { color: colors.primaryForeground, fontWeight: "600", fontSize: 13 },
  smallOutline: {
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    minHeight: 36,
    justifyContent: "center",
  },
  smallOutlineText: { color: colors.foreground, fontWeight: "600", fontSize: 13 },
  linkButton: { paddingVertical: spacing.sm, paddingHorizontal: spacing.xs, minHeight: 36, justifyContent: "center" },
  linkText: { fontSize: 13, color: colors.mutedForeground },
  doneBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.card,
    alignItems: "center",
    justifyContent: "center",
  },
  chipRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.xs, paddingVertical: 2 },
  chipWrap: { flexDirection: "row", alignItems: "flex-end", gap: spacing.xs },
  nextWeek: { fontSize: 11, fontWeight: "700", color: colors.mutedForeground, marginLeft: spacing.sm, marginRight: spacing.xs, paddingBottom: spacing.sm },
  chip: {
    minWidth: 52,
    minHeight: 56,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing.xs,
    backgroundColor: colors.card,
  },
  chipToday: { borderColor: colors.primary },
  chipDisabled: { opacity: 0.4 },
  chipWeekday: { fontSize: 11, color: colors.mutedForeground, fontWeight: "600" },
  chipDay: { fontSize: 18, fontWeight: "700", color: colors.foreground },
});
