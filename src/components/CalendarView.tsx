// Calendar for the Together tab (v1.1). Same month grid, birthdays/anniversary rings and
// activity grouping as before. What changed:
//  - tapping a day opens a small panel at the bottom (not a full-screen modal)
//  - the panel carries Edit / Delete for my own logged moments (the edit form itself is the
//    same bottom sheet as logging, owned by the home screen)
//  - today and every earlier day can be logged: tap the day, then "Log" (today) or "Log this day".
//  - planned moments (flag `planned_moments`) show here as ❓ (waiting) and ❗ (agreed) on
//    future days only; today and future days offer "Plan this day"; the partner can only
//    confirm; a plan can only be removed, never logged ahead of time; a plan can carry a short
//    optional note (e.g. "Maybe some toys?") that both of us see in the day panel
import { useEffect, useMemo, useState } from "react";
import { View, Text, Pressable, Modal, StyleSheet, Alert, TextInput, KeyboardAvoidingView, Platform } from "react-native";
import { ChevronLeft, ChevronRight, MapPin } from "lucide-react-native";
import OnThisDay from "./OnThisDay";
import { useFeatureFlag } from "../lib/featureFlags";
import { countryFlag } from "../lib/countryFlag";
import { supabase } from "../integrations/supabase/client";
import { colors, radius, spacing } from "../theme/colors";
import type { MomentsApi, DayMoment } from "../hooks/useMoments";
import { NOTE_MAX } from "../lib/plannedMoments";
import {
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  format,
  isSameMonth,
  isToday,
  addMonths,
  subMonths,
  startOfWeek,
  endOfWeek,
} from "date-fns";

export interface CalendarActivity {
  id: string;
  activity_date: string;
  user_id: string;
  emoji?: string | null;
  notes?: string | null;
  location_label?: string | null;
  location_country?: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
}
type Activity = CalendarActivity;

interface Profile {
  user_id: string;
  name: string | null;
  birthday?: string | null;
}

interface CalendarViewProps {
  activities: Activity[];
  currentUserId?: string;
  onDelete: (id: string) => void;
  onEdit: (activity: Activity) => void;
  /** Opens the log sheet for that day (today or an earlier day). */
  onLogDay: (day: Date) => void;
  /** Planned moments; absent or disabled while the flag is off. */
  moments?: MomentsApi;
}

const COLUMNS = 7;
const CELL_WIDTH_PERCENT = `${100 / COLUMNS}%`;

function chunkDays<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(items.slice(i, i + size));
  }
  return rows;
}

export default function CalendarView({ activities, currentUserId, onDelete, onEdit, onLogDay, moments }: CalendarViewProps) {
  const onThisDayEnabled = useFeatureFlag("on_this_day");
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [planNote, setPlanNote] = useState("");
  // A note belongs to the day it was typed for.
  const selectedKey = selectedDay ? format(selectedDay, "yyyy-MM-dd") : null;
  useEffect(() => {
    setPlanNote("");
  }, [selectedKey]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [anniversary, setAnniversary] = useState<string | null>(null);
  useEffect(() => {
    const fetchProfiles = async () => {
      const userIds = [...new Set(activities.map((a) => a.user_id))];
      if (userIds.length === 0) return;
      const { data, error } = await supabase
        .from("profiles")
        .select("user_id, name, birthday")
        .in("user_id", userIds);
      if (data && !error) {
        const profileMap: Record<string, Profile> = {};
        data.forEach((profile: Profile) => {
          profileMap[profile.user_id] = profile;
        });
        setProfiles(profileMap);
      }
    };
    fetchProfiles();
  }, [activities]);

  useEffect(() => {
    const fetchAnniversary = async () => {
      if (!currentUserId) return;
      const { data } = await supabase
        .from("couples")
        .select("anniversary")
        .or(`user1_id.eq.${currentUserId},user2_id.eq.${currentUserId}`)
        .maybeSingle();
      if (data?.anniversary) setAnniversary(data.anniversary);
    };
    fetchAnniversary();
  }, [currentUserId]);

  const activitiesByDate = useMemo(() => {
    const grouped: Record<string, Activity[]> = {};
    activities.forEach((activity) => {
      const dateKey = format(new Date(activity.activity_date), "yyyy-MM-dd");
      if (!grouped[dateKey]) grouped[dateKey] = [];
      grouped[dateKey].push(activity);
    });
    return grouped;
  }, [activities]);

  const calendarDays = useMemo(() => {
    const start = startOfMonth(currentMonth);
    const end = endOfMonth(currentMonth);
    const startWeek = startOfWeek(start, { weekStartsOn: 1 });
    const endWeek = endOfWeek(end, { weekStartsOn: 1 });
    return eachDayOfInterval({ start: startWeek, end: endWeek });
  }, [currentMonth]);

  const getDayActivities = (day: Date) => activitiesByDate[format(day, "yyyy-MM-dd")] || [];

  const getSpecialEvent = (day: Date) => {
    const monthDay = format(day, "MM-dd");
    let isBirthday = false;
    let isAnniversary = false;
    let birthdayName = "";

    for (const profile of Object.values(profiles)) {
      if (profile.birthday) {
        const birthdayMonthDay = format(new Date(profile.birthday), "MM-dd");
        if (birthdayMonthDay === monthDay) {
          isBirthday = true;
          birthdayName = profile.user_id === currentUserId ? "you" : profile.name || "";
        }
      }
    }

    if (anniversary) {
      const anniversaryMonthDay = format(new Date(anniversary), "MM-dd");
      if (anniversaryMonthDay === monthDay) isAnniversary = true;
    }

    let message = "";
    if (isBirthday && isAnniversary) message = `🎂 Happy birthday ${birthdayName}! 🫶 Happy anniversary`;
    else if (isBirthday) message = `🎂 Happy birthday ${birthdayName}!`;
    else if (isAnniversary) message = "🫶 Happy anniversary";

    return { isBirthday, isAnniversary, birthdayName, message };
  };

  const monthHighlights = useMemo(() => {
    const highlights: Array<{ date: Date; type: "birthday" | "anniversary"; name?: string }> = [];
    calendarDays.forEach((day) => {
      if (isSameMonth(day, currentMonth)) {
        const special = getSpecialEvent(day);
        if (special.isBirthday) highlights.push({ date: day, type: "birthday", name: special.birthdayName });
        if (special.isAnniversary) highlights.push({ date: day, type: "anniversary" });
      }
    });
    return highlights;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendarDays, currentMonth, profiles, anniversary]);
  const dayKey = (d: Date) => format(d, "yyyy-MM-dd");
  const todayKey = moments?.today ?? dayKey(new Date());
  const plansFor = (d: Date): DayMoment[] => (moments?.enabled ? moments.byDay[dayKey(d)] ?? [] : []);

  const handleDayPress = (day: Date) => {
    if (!isSameMonth(day, currentMonth)) return;
    const key = dayKey(day);
    const special = getSpecialEvent(day);
    const hasContent = getDayActivities(day).length > 0 || special.isBirthday || special.isAnniversary;
    const canPlan = !!moments?.enabled && key >= todayKey;
    const canLog = key <= todayKey;
    if (hasContent || canPlan || canLog) setSelectedDay(day);
  };

  const handleDelete = (id: string) => {
    Alert.alert("Delete this activity?", "This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          onDelete(id);
          setSelectedDay(null);
        },
      },
    ]);
  };

  const weekdayLabels = ["M", "T", "W", "T", "F", "S", "S"];

  // ---- the panel for the selected day ----
  const renderPanel = () => {
    if (!selectedDay) return null;
    const key = dayKey(selectedDay);
    const dayActs = getDayActivities(selectedDay);
    const special = getSpecialEvent(selectedDay);
    const plans = plansFor(selectedDay);
    const isTodayKey = key === todayKey;
    const partnerName = moments?.partnerName ?? "Your partner";
    const planOpen = !!moments?.enabled && key >= todayKey;
    const tooFar = planOpen && !!moments?.lastDay && key > moments.lastDay;
    const canLogDay = key <= todayKey;

    return (
      <>
        <Text style={styles.panelTitle}>{format(selectedDay, "EEEE d MMMM")}</Text>

        {(special.isBirthday || special.isAnniversary) && (
          <View style={styles.specialBanner}>
            <Text style={styles.specialBannerText}>{special.message}</Text>
          </View>
        )}

        {dayActs.map((activity) => {
          const isCurrentUser = currentUserId === activity.user_id;
          const loggedBy = profiles[activity.user_id]?.name || "Unknown";
          return (
            <View key={activity.id} style={styles.activityCard}>
              <View style={styles.activityTop}>
                {activity.emoji ? <Text style={styles.activityEmoji}>{activity.emoji}</Text> : null}
                <View style={styles.activityInfo}>
                  <Text style={styles.activityMeta}>
                    {new Date(activity.activity_date).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    {" · by "}
                    {isCurrentUser ? "you" : loggedBy}
                  </Text>
                  {activity.notes ? <Text style={styles.activityNotes}>{activity.notes}</Text> : null}
                  {activity.location_label ? (
                    <View style={styles.locationRow}>
                      <MapPin size={12} color={colors.mutedForeground} />
                      <Text style={styles.activityMeta}>
                        {countryFlag(activity.location_country)} {activity.location_label}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
              {isCurrentUser && (
                <View style={styles.buttonRow}>
                  <Pressable
                    style={[styles.btnDark, styles.btnFlex]}
                    onPress={() => {
                      setSelectedDay(null);
                      // iOS drops a modal that opens while another is still closing, so wait for the panel.
                      setTimeout(() => onEdit(activity), 400);
                    }}
                  >
                    <Text style={styles.btnDarkText}>Edit</Text>
                  </Pressable>
                  <Pressable style={[styles.btnGhost, styles.btnFlex]} onPress={() => handleDelete(activity.id)}>
                    <Text style={styles.btnGhostDestructiveText}>Delete</Text>
                  </Pressable>
                </View>
              )}
            </View>
          );
        })}

        {dayActs.length === 0 &&
          plans.map((m) => (
            <View key={m.id} style={styles.planBox}>
              <Text style={styles.planEmoji}>{m.confirmed ? "❗" : "❓"}</Text>
              <View style={styles.planBody}>
                <Text style={styles.planText}>
                  {m.mine
                    ? m.confirmed
                      ? `You planned this. ${partnerName} said sounds good.`
                      : `You planned this. Waiting for ${partnerName}.`
                    : m.confirmed
                      ? `${partnerName} suggested this day. You said sounds good.`
                      : `${partnerName} suggested this day.`}
                </Text>
                {!!m.note && <Text style={styles.planNote}>{`\u201C${m.note}\u201D`}</Text>}
              </View>
            </View>
          ))}

        {/* Actions */}
        {dayActs.length === 0 && plans.some((m) => !m.mine && !m.confirmed) && (
          <Pressable
            style={styles.btnDark}
            disabled={moments?.busy}
            onPress={async () => {
              const m = plans.find((p) => !p.mine && !p.confirmed);
              if (m) await moments?.confirm(m);
            }}
          >
            <Text style={styles.btnDarkText}>Sounds good</Text>
          </Pressable>
        )}

        {dayActs.length === 0 && planOpen && plans.length === 0 && !tooFar && (
          <>
            <TextInput
              style={styles.noteInput}
              value={planNote}
              onChangeText={setPlanNote}
              placeholder="Add a note (optional), e.g. Maybe some toys?"
              placeholderTextColor={colors.mutedForeground}
              maxLength={NOTE_MAX}
              multiline
              accessibilityLabel="Note for this plan"
            />
            <Pressable
              style={styles.btnDark}
              disabled={moments?.busy}
              onPress={async () => {
                const note = planNote;
                await moments?.plan(key, note);
                setPlanNote("");
              }}
            >
              <Text style={styles.btnDarkText}>Plan this day</Text>
            </Pressable>
          </>
        )}

        {dayActs.length === 0 && tooFar && <Text style={styles.hint}>Too far ahead to plan yet.</Text>}

        {canLogDay && (
          <Pressable
            style={styles.btnGhost}
            onPress={() => {
              const day = selectedDay;
              setSelectedDay(null);
              // iOS drops a modal that opens while another is still closing, so wait for the panel.
              setTimeout(() => onLogDay(day), 400);
            }}
          >
            <Text style={styles.btnGhostText}>{isTodayKey ? "Log" : "Log this day"}</Text>
          </Pressable>
        )}

        {dayActs.length === 0 &&
          plans
            .filter((m) => m.mine)
            .map((m) => (
              <Pressable
                key={m.id}
                style={styles.btnGhost}
                disabled={moments?.busy}
                onPress={() => {
                  Alert.alert("Remove this plan?", "Your partner isn't notified.", [
                    { text: "Keep it", style: "cancel" },
                    {
                      text: "Remove plan",
                      style: "destructive",
                      onPress: async () => {
                        await moments?.remove(m);
                        setSelectedDay(null);
                      },
                    },
                  ]);
                }}
              >
                <Text style={styles.btnGhostDestructiveText}>Remove plan</Text>
              </Pressable>
            ))}
      </>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        {/* Month navigation */}
        <View style={styles.monthNav}>
          <Pressable onPress={() => setCurrentMonth((prev) => subMonths(prev, 1))} style={styles.navButton}>
            <ChevronLeft size={18} color={colors.foreground} />
          </Pressable>
          <Text style={styles.monthLabel}>{format(currentMonth, "MMMM yyyy")}</Text>
          <Pressable onPress={() => setCurrentMonth((prev) => addMonths(prev, 1))} style={styles.navButton}>
            <ChevronRight size={18} color={colors.foreground} />
          </Pressable>
        </View>

        {/* Highlights */}
        {monthHighlights.length > 0 && (
          <View style={styles.highlightsBox}>
            <Text style={styles.highlightsLabel}>This month:</Text>
            <View style={styles.highlightsRow}>
              {monthHighlights.map((highlight, idx) => (
                <Pressable
                  key={idx}
                  style={styles.highlightChip}
                  onPress={() => {
                    setCurrentMonth(highlight.date);
                    handleDayPress(highlight.date);
                  }}
                >
                  <Text style={styles.highlightChipText}>
                    {highlight.type === "birthday" ? "🎂" : "💍"}{" "}
                    {highlight.type === "birthday"
                      ? `Birthday ${highlight.name ? `(${highlight.name})` : ""} on ${format(highlight.date, "MMM d")}`
                      : `Anniversary on ${format(highlight.date, "MMM d")}`}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* Weekday headers */}
        <View style={styles.weekRow}>
          {weekdayLabels.map((label, i) => (
            <View key={i} style={styles.cell}>
              <Text style={styles.weekdayLabel}>{label}</Text>
            </View>
          ))}
        </View>

        {/* Day grid - chunked into weeks of 7 with percentage-width cells.
            An earlier version computed a fixed pixel cell size from screen
            width and let flexWrap wrap automatically; a slightly-too-large
            computed size made flexWrap fit only 6 per row instead of 7,
            shifting every following day left by one column (visible as a
            permanently empty Sunday column). Percentage widths inside
            explicit week rows make 7-per-row exact by construction. */}
        {chunkDays(calendarDays, COLUMNS).map((week, weekIndex) => (
          <View key={weekIndex} style={styles.weekRow}>
            {week.map((day, index) => {
              const dayActivities = getDayActivities(day);
              const hasActivities = dayActivities.length > 0;
              const activityCount = dayActivities.length;
              const isCurrentMonth = isSameMonth(day, currentMonth);
              const isCurrentDay = isToday(day);
              const lastEmoji = hasActivities ? dayActivities[dayActivities.length - 1].emoji : null;
              const specialEvent = getSpecialEvent(day);
              const isClickable = hasActivities || specialEvent.isBirthday || specialEvent.isAnniversary;
              const dayPlans = plansFor(day);
              const planEmoji = !hasActivities && dayPlans.length > 0 ? (dayPlans.some((m) => m.confirmed) ? "❗" : "❓") : null;
              const canPlanDay = !!moments?.enabled && dayKey(day) >= todayKey;
              const canLogDay = dayKey(day) <= todayKey;
              const isSelected = !!selectedDay && dayKey(selectedDay) === dayKey(day);

              return (
                <Pressable
                  key={index}
                  onPress={() => handleDayPress(day)}
                  disabled={!isCurrentMonth || !(isClickable || canPlanDay || canLogDay)}
                  style={[
                    styles.dayCell,
                    !isCurrentMonth && styles.dayCellFaded,
                    isCurrentDay && styles.dayCellToday,
                    isSelected && styles.dayCellSelected,
                  ]}
                >
                  {specialEvent.isAnniversary && <View style={styles.anniversaryRing} />}
                  {specialEvent.isBirthday && (
                    <View style={[styles.birthdayRing, specialEvent.isAnniversary && styles.birthdayRingInset]} />
                  )}

                  {!lastEmoji && planEmoji ? (
                    <View style={styles.dayEmojiWrap}>
                      <Text style={styles.dayEmoji}>{planEmoji}</Text>
                    </View>
                  ) : lastEmoji ? (
                    <View style={styles.dayEmojiWrap}>
                      <Text style={styles.dayEmoji}>{lastEmoji}</Text>
                      {activityCount > 1 && (
                        <View style={styles.dotsRow}>
                          {Array.from({ length: Math.min(activityCount, 5) }).map((_, i) => (
                            <View key={i} style={styles.dot} />
                          ))}
                        </View>
                      )}
                    </View>
                  ) : (
                    <Text style={[styles.dayNumber, !isCurrentMonth && styles.dayNumberFaded]}>
                      {format(day, "d")}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {onThisDayEnabled && <OnThisDay activities={activities} userId={currentUserId} />}

      {/* Day panel */}
      <Modal visible={selectedDay !== null} transparent animationType="slide" onRequestClose={() => setSelectedDay(null)}>
        <KeyboardAvoidingView style={styles.panelRoot} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <Pressable style={styles.panelDim} onPress={() => setSelectedDay(null)} accessibilityLabel="Close" />
          <View style={styles.panel}>
            <View style={styles.grabber} />
            {renderPanel()}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.lg,
  },
  navButton: {
    padding: spacing.sm,
  },
  monthLabel: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.foreground,
  },
  highlightsBox: {
    backgroundColor: colors.primary + "0d",
    borderColor: colors.primary + "33",
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.sm,
    marginBottom: spacing.md,
  },
  highlightsLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.mutedForeground,
    marginBottom: spacing.xs,
  },
  highlightsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  highlightChip: {
    backgroundColor: colors.card,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  highlightChipText: {
    fontSize: 12,
    color: colors.foreground,
  },
  weekRow: {
    flexDirection: "row",
    marginBottom: spacing.xs,
  },
  cell: {
    width: CELL_WIDTH_PERCENT,
    alignItems: "center",
  },
  weekdayLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.mutedForeground,
  },
  dayCell: {
    width: CELL_WIDTH_PERCENT,
    height: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  dayCellFaded: {
    opacity: 0.3,
  },
  dayCellToday: {
    borderWidth: 2,
    borderColor: colors.primary,
  },
  anniversaryRing: {
    position: "absolute",
    top: 2,
    left: 2,
    right: 2,
    bottom: 2,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: "#FF6B6B66",
  },
  birthdayRing: {
    position: "absolute",
    top: 2,
    left: 2,
    right: 2,
    bottom: 2,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: "#D9C6F080",
  },
  birthdayRingInset: {
    top: 6,
    left: 6,
    right: 6,
    bottom: 6,
  },
  dayEmojiWrap: {
    alignItems: "center",
    gap: 2,
  },
  dayEmoji: {
    fontSize: 18,
  },
  dotsRow: {
    flexDirection: "row",
    gap: 2,
  },
  dot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: "#FF6B6B80",
  },
  dayNumber: {
    fontSize: 14,
    color: colors.foreground,
  },
  dayNumberFaded: {
    color: colors.mutedForeground,
  },  dayCellSelected: {
    borderWidth: 2,
    borderColor: colors.foreground,
  },
  panelRoot: { flex: 1, justifyContent: "flex-end" },
  panelDim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(44,34,33,0.35)" },
  panel: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingBottom: 34,
    paddingTop: 10,
    gap: spacing.sm,
  },
  grabber: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: 4 },
  panelTitle: { fontSize: 17, fontWeight: "700", color: colors.foreground },
  specialBanner: { backgroundColor: colors.primary + "1a", borderRadius: radius.sm, padding: spacing.sm },
  specialBannerText: { fontSize: 14, color: colors.foreground, textAlign: "center" },
  activityCard: { backgroundColor: colors.card, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  activityTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  activityEmoji: { fontSize: 30 },
  activityInfo: { flex: 1 },
  activityMeta: { fontSize: 13, fontWeight: "600", color: colors.mutedForeground },
  activityNotes: { fontSize: 14, color: colors.foreground, marginTop: 2 },
  locationRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  buttonRow: { flexDirection: "row", gap: spacing.sm },
  btnFlex: { flex: 1 },
  btnDark: { backgroundColor: colors.foreground, borderRadius: radius.md, paddingVertical: 14, alignItems: "center" },
  btnDarkText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  btnGhost: { borderRadius: radius.md, paddingVertical: 13, alignItems: "center", borderWidth: 1, borderColor: colors.border },
  btnGhostText: { color: colors.foreground, fontSize: 15, fontWeight: "600" },
  btnGhostDestructiveText: { color: "#B0443A", fontSize: 15, fontWeight: "600" },
  planBox: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.card, borderRadius: radius.md, padding: spacing.md },
  planEmoji: { fontSize: 28 },
  planBody: { flex: 1, gap: 4 },
  planText: { fontSize: 14, color: colors.foreground },
  planNote: { fontSize: 15, fontWeight: "600", color: colors.foreground },
  noteInput: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.foreground,
    minHeight: 48,
    maxHeight: 96,
  },
  hint: { fontSize: 13, color: colors.mutedForeground, textAlign: "center" },
});
