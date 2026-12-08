// Home for the app (v1.1). Structure: a black top bar, then one of four places chosen in the black
// bottom bar: Together (header, streak and year goal, Log Now, calendar), Map, Insights and Us
// (profile). Logging and editing a moment use the same bottom sheet (LogSheet). Planned moments
// live in the calendar only (hook useMoments, behind flag `planned_moments`).
//
// The partner connection works with an 8-character code generated from the invitation row's
// UUID (couple_invitations.id.substring(0,8)).
import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  Alert,
  ActivityIndicator,
  ScrollView,
  RefreshControl,
  Share,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ExpoLinking from "expo-linking";
import { useNavigation, useRoute } from "@react-navigation/native";
import * as Clipboard from "expo-clipboard";
import { format } from "date-fns";
import { Heart, Info, Copy, Plus, Sparkles } from "lucide-react-native";
import { supabase } from "../integrations/supabase/client";
import { invokeFunction } from "../lib/supabaseFunctions";
import { reportError } from "../lib/monitoring";
import { registerForPushNotificationsAsync } from "../lib/pushNotifications";
import { PENDING_INVITE_CODE_KEY, extractInviteCode } from "../lib/storageKeys";
import { useAnalytics } from "../hooks/useAnalytics";
import { useMoments } from "../hooks/useMoments";
import { LocationValue } from "../components/LocationPicker";
import LogSheet, { type LogSheetInitial } from "../components/LogSheet";
import BottomBar, { type TabKey } from "../components/BottomBar";
import CalendarView, { type CalendarActivity } from "../components/CalendarView";
import ActivityMapView from "../components/ActivityMapView";
import StatsView from "../components/StatsView";
import StreakCard from "../components/StreakCard";
import MapCard from "../components/MapCard";
import InsightsCard from "../components/InsightsCard";
import WeeklyQuestion from "../components/WeeklyQuestion";
import ProfileScreen from "./ProfileScreen";
import { useFeatureFlag } from "../lib/featureFlags";
import { colors, radius, spacing } from "../theme/colors";

interface Activity {
  id: string;
  user_id: string;
  activity_date: string;
  created_at: string;
  emoji?: string | null;
  notes?: string | null;
  location_label?: string | null;
  location_country?: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
}

function formatElapsed(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const hours = Math.floor(diffMs / 3600000);
  if (hours < 1) return "less than an hour";
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function getCohortKeyFromAnniversary(anniversary: string): string {
  const anniversaryDate = new Date(anniversary);
  const yearsTogether = (Date.now() - anniversaryDate.getTime()) / (1000 * 60 * 60 * 24 * 365.25);
  if (yearsTogether < 1) return "rel_0-1";
  if (yearsTogether < 3) return "rel_1-3";
  if (yearsTogether < 7) return "rel_3-7";
  if (yearsTogether < 15) return "rel_7-15";
  return "rel_15+";
}


export default function HomeScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { track } = useAnalytics();

  // Three things (Ticket 16/17): the card only mounts when the database flag is on for this user.
  const threeThingsEnabled = useFeatureFlag("three_things");
  const [questionRefreshToken, setQuestionRefreshToken] = useState(0);
  const [questionFocusToken, setQuestionFocusToken] = useState(0);

  // Planned moments (Ticket 18): shown in the calendar only when the database flag is on for this user.
  const plannedMomentsEnabled = useFeatureFlag("planned_moments");
  const [momentsFocusToken, setMomentsFocusToken] = useState(0);

  const [userId, setUserId] = useState<string | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const [checkingPartner, setCheckingPartner] = useState(true);
  const [hasPartner, setHasPartner] = useState(false);
  const [partnerName, setPartnerName] = useState("");
  const [connectedDate, setConnectedDate] = useState("");
  const [benchmarkOptIn, setBenchmarkOptIn] = useState(false);
  const [anniversary, setAnniversary] = useState<string | null>(null);
  const [cohortData, setCohortData] = useState<any>(null);

  const [myInvitationCode, setMyInvitationCode] = useState<string | null>(null);
  const [invitationCreatedAt, setInvitationCreatedAt] = useState<string | null>(null);
  const [enterCode, setEnterCode] = useState("");
  const [inviteSenderName, setInviteSenderName] = useState<string | null>(null);
  const [checkingInvitePreview, setCheckingInvitePreview] = useState(false);
  const [sendingInvitation, setSendingInvitation] = useState(false);

  // The sheet for logging a moment and for editing one. `sheet` null = closed; `lastSheet` keeps the
  // contents while the sheet slides away.
  const [sheet, setSheet] = useState<{ mode: "log" | "edit"; editId: string | null; initial: LogSheetInitial } | null>(null);
  const [lastSheet, setLastSheet] = useState<{ mode: "log" | "edit"; initial: LogSheetInitial }>({
    mode: "log",
    initial: { date: new Date(), emoji: "", notes: "", location: null },
  });
  const [tab, setTab] = useState<TabKey>("together");

  // Planned moments for the calendar (does nothing while the flag is off or without a partner).
  const moments = useMoments(plannedMomentsEnabled && hasPartner, questionRefreshToken);
  const reloadMoments = moments.reload;
  useEffect(() => {
    if (momentsFocusToken > 0) reloadMoments();
  }, [momentsFocusToken, reloadMoments]);

  const fetchActivities = useCallback(async (uid: string) => {
    const { data: partnerId } = await supabase.rpc("get_partner_id", { user_id: uid });
    const userIds = partnerId ? [uid, partnerId] : [uid];
    const { data, error } = await supabase
      .from("activities")
      .select("*")
      .in("user_id", userIds)
      .order("activity_date", { ascending: false });
    if (!error) setActivities(data || []);
  }, []);

  const checkInvitations = useCallback(async (uid: string) => {
    const { data: myInvite } = await supabase
      .from("couple_invitations")
      .select("*")
      .eq("sender_id", uid)
      .eq("status", "pending")
      .maybeSingle();
    if (myInvite) {
      setMyInvitationCode(myInvite.id.substring(0, 8).toUpperCase());
      setInvitationCreatedAt(myInvite.created_at);
    }
  }, []);

  const checkPartnerStatus = useCallback(
    async (uid: string) => {
      setCheckingPartner(true);
      const { data, error } = await supabase
        .from("couples")
        .select("*")
        .or(`user1_id.eq.${uid},user2_id.eq.${uid}`)
        .maybeSingle();

      if (error || !data) {
        setHasPartner(false);
        setPartnerName("");
        setConnectedDate("");
        checkInvitations(uid);
        setCheckingPartner(false);
        return;
      }

      setHasPartner(true);
      setConnectedDate(data.created_at);
      setAnniversary(data.anniversary || null);

      const partnerId = data.user1_id === uid ? data.user2_id : data.user1_id;
      const { data: partnerProfile } = await supabase
        .from("profiles")
        .select("name")
        .eq("user_id", partnerId)
        .maybeSingle();
      if (partnerProfile) setPartnerName(partnerProfile.name || "Your Partner");

      const { data: myProfile } = await supabase
        .from("profiles")
        .select("benchmark_opt_in")
        .eq("user_id", uid)
        .maybeSingle();
      setBenchmarkOptIn(myProfile?.benchmark_opt_in || false);

      if (myProfile?.benchmark_opt_in && data.anniversary) {
        const cohortKey = getCohortKeyFromAnniversary(data.anniversary);
        const currentPeriod = new Date().toISOString().slice(0, 7);
        const { data: cohort } = await supabase
          .from("benchmark_cohorts")
          .select("*")
          .eq("cohort_key", cohortKey)
          .eq("period_type", "month")
          .eq("period", currentPeriod)
          .maybeSingle();
        setCohortData(cohort);
      }

      await fetchActivities(uid);
      setCheckingPartner(false);
    },
    [checkInvitations, fetchActivities],
  );

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      const uid = data.user?.id;
      if (uid) {
        setUserId(uid);
        checkPartnerStatus(uid);
        registerForPushNotificationsAsync();
      }
    });
  }, [checkPartnerStatus]);

  // Looks up who sent an invite code, purely for display ("X invited
  // you!") before the user commits to connecting. Silent on failure
  // (invalid/expired code, or not logged in yet) - the UI just falls
  // back to the generic connect card in that case, no error shown here
  // since this is a preview, not a submission.
  const previewInviteCode = useCallback(async (code: string) => {
    setCheckingInvitePreview(true);
    try {
      const { data, error } = await invokeFunction("validate-invitation-code", {
        body: { code },
      });
      if (!error && data?.success) {
        setInviteSenderName(data.invitation?.sender_name || "Your partner");
      }
    } catch {
      // silent - falls back to the generic connect UI
    } finally {
      setCheckingInvitePreview(false);
    }
  }, []);

  // Handle an incoming invite link (fiftytwoormore://connect?code=XXXXXXXX),
  // e.g. tapped from a Messages/WhatsApp share sent by a partner. Prefills
  // the "enter code" field so the recipient just has to confirm, instead of
  // typing 8 characters by hand. Covers both cold start (app not yet open)
  // and the app already running in the background.
  useEffect(() => {
    const applyIncomingUrl = (url: string | null) => {
      if (!url) return;
      const { hostname, path, queryParams } = ExpoLinking.parse(url);
      const isConnectLink = hostname === "connect" || path === "connect" || url.includes("connect");
      const code = (typeof queryParams?.code === "string" ? queryParams.code : null) ?? extractInviteCode(url);
      if (isConnectLink && code) {
        setEnterCode(code.toUpperCase());
        previewInviteCode(code);
        track("invitation_link_opened");
      }
    };

    ExpoLinking.getInitialURL().then(applyIncomingUrl);
    const subscription = ExpoLinking.addEventListener("url", (event) => applyIncomingUrl(event.url));
    return () => subscription.remove();
  }, [track, previewInviteCode]);

  // Fallback for the same invite code, read from AsyncStorage instead of
  // the live URL. Needed because a brand-new recipient's journey is
  // invite link -> sign up -> check email -> tap confirmation link, and
  // that last tap relaunches the app via a *different* deep link
  // ("email-confirmed"), which would otherwise lose the original code
  // entirely by the time they land here. RootNavigator persists it when
  // the connect link first arrives; this consumes and clears it once.
  useEffect(() => {
    if (enterCode) return;
    AsyncStorage.getItem(PENDING_INVITE_CODE_KEY).then((code) => {
      if (code) {
        setEnterCode(code.toUpperCase());
        previewInviteCode(code);
        AsyncStorage.removeItem(PENDING_INVITE_CODE_KEY);
      }
    });
  }, [enterCode, previewInviteCode]);

  const onRefresh = async () => {
    if (!userId) return;
    setRefreshing(true);
    setQuestionRefreshToken((n) => n + 1);
    await checkPartnerStatus(userId);
    setRefreshing(false);
  };

  const generateInvitationCode = async () => {
    if (!userId) return;
    setSendingInvitation(true);
    try {
      const { data, error } = await supabase
        .from("couple_invitations")
        .insert([{ sender_id: userId, receiver_email: "" }])
        .select()
        .single();
      if (error) throw error;
      setMyInvitationCode(data.id.substring(0, 8).toUpperCase());
      setInvitationCreatedAt(data.created_at);
      track("invitation_code_generated");
    } catch (error: any) {
      reportError(error, { flow: "invitation_generate" });
      Alert.alert("Error", error.message);
    } finally {
      setSendingInvitation(false);
    }
  };

  const copyInvitationCode = async () => {
    if (myInvitationCode) {
      await Clipboard.setStringAsync(myInvitationCode);
      track("invitation_code_shared", { method: "copy" });
      Alert.alert("Copied!", "Invitation code copied to clipboard.");
    }
  };

  const shareInvitationLink = async () => {
    if (!myInvitationCode) return;
    // Goes through the web bridge page instead of a raw fiftytwoormore://
    // link - a custom URL scheme fails completely silently if the
    // recipient doesn't have the app installed yet (very likely for a
    // first-time invite), or opens it on a desktop. The bridge page
    // handles both: opens the app directly if installed, shows a
    // friendly fallback otherwise.
    const link = `https://fiftytwoormore.com/app-redirect?type=connect&code=${encodeURIComponent(myInvitationCode)}`;
    try {
      await Share.share({
        message: `Join me on fiftytwoormore so we can start tracking our moments together: ${link}`,
      });
      track("invitation_code_shared", { method: "link" });
    } catch (error) {
      console.error("Error sharing invitation link:", error);
    }
  };

  const handleConnectWithCode = async () => {
    if (!enterCode || !userId) {
      Alert.alert("Error", "Please enter an invitation code");
      return;
    }
    setSendingInvitation(true);
    try {
      const { data, error: validateError } = await invokeFunction("validate-invitation-code", {
        body: { code: enterCode },
      });
      if (validateError || !data?.success) {
        track("invitation_code_entered", { valid: false, reason: data?.error || "invalid_or_expired" });
        Alert.alert("Invalid code", data?.error || "This invitation code doesn't exist or has expired.");
        return;
      }

      const matchingInvite = data.invitation;
      const { error: updateError } = await supabase
        .from("couple_invitations")
        .update({ status: "accepted" })
        .eq("id", matchingInvite.id);
      if (updateError) throw updateError;

      const ids = [matchingInvite.sender_id, userId].sort();
      const { error: coupleError } = await supabase.from("couples").insert([{ user1_id: ids[0], user2_id: ids[1] }]);
      if (coupleError) throw coupleError;

      // Push notification to both parties. This replaces the old
      // notify-partner-connected email, which turned out to never fire in
      // the real (code-based) connect flow - see BACKLOG.md Ticket 2.
      // Best-effort: a failure here shouldn't block the connection itself.
      try {
        await invokeFunction("notify-partner-connected-push", {
          body: { partner_id: matchingInvite.sender_id },
        });
      } catch (pushError) {
        console.error("Error sending partner-connected push:", pushError);
      }

      track("couple_formed");
      track("invitation_code_entered", { valid: true });
      Alert.alert("Connected!", "You and your partner are now connected.");
      checkPartnerStatus(userId);
    } catch (error: any) {
      reportError(error, { flow: "invitation_connect" });
      Alert.alert("Error", error.message);
    } finally {
      setSendingInvitation(false);
    }
  };

  const closeSheet = () => setSheet(null);

  const handleLogActivity = async (activityDate: Date, emoji: string, notes?: string, location?: LocationValue | null) => {
    if (!userId) return;
    const { error } = await supabase.from("activities").insert([
      {
        user_id: userId,
        activity_date: activityDate.toISOString(),
        emoji: emoji || null,
        notes: notes || null,
        location_label: location?.label || null,
        location_country: location?.country || null,
        location_lat: location?.lat ?? null,
        location_lng: location?.lng ?? null,
      },
    ]);

    if (error) {
      reportError(error, { flow: "activity_log" });
      Alert.alert("Error", "Failed to log activity");
    } else {
      const isFirstActivity = activities.length === 0;
      track(isFirstActivity ? "first_activity_logged" : "activity_logged", { has_partner: hasPartner, emoji: emoji || "" });
      fetchActivities(userId);
      closeSheet();
      // Logging on a day that has my plan replaces the plan. A failure there must not undo the log.
      if (plannedMomentsEnabled) moments.completeForDay(format(activityDate, "yyyy-MM-dd"));
    }
  };

  const handleSheetSubmit = (date: Date, emoji: string, notes: string, location: LocationValue | null) => {
    if (sheet?.mode === "edit" && sheet.editId) {
      handleUpdateActivity(sheet.editId, date, emoji, notes, location);
      closeSheet();
    } else {
      handleLogActivity(date, emoji, notes, location);
    }
  };

  const handleUpdateActivity = async (
    id: string,
    activityDate: Date,
    emoji: string,
    notes?: string,
    location?: LocationValue | null,
  ) => {
    const { error } = await supabase
      .from("activities")
      .update({
        activity_date: activityDate.toISOString(),
        emoji,
        notes: notes || null,
        location_label: location?.label ?? null,
        location_country: location?.country ?? null,
        location_lat: location?.lat ?? null,
        location_lng: location?.lng ?? null,
      })
      .eq("id", id);
    if (error) Alert.alert("Error", "Failed to update activity");
    else if (userId) fetchActivities(userId);
  };

  const handleDeleteActivity = async (id: string) => {
    const { error } = await supabase.from("activities").delete().eq("id", id);
    if (error) Alert.alert("Error", "Failed to delete activity");
    else if (userId) fetchActivities(userId);
  };

  // Log Now and "Log" on today open the same sheet, empty and set to now. The location starts empty so
  // the quick-pick chips (your top 3 places), GPS or the map are the one clear way to pick one.
  const openLogSheet = () => {
    setSheet({ mode: "log", editId: null, initial: { date: new Date(), emoji: "", notes: "", location: null } });
  };

  // Logs a moment on a given day from the calendar: today (now) or an earlier day (that day at 12:00,
  // the date and time can be changed in the sheet).
  const openLogSheetForDay = (day: Date) => {
    const now = new Date();
    const sameDay =
      day.getFullYear() === now.getFullYear() && day.getMonth() === now.getMonth() && day.getDate() === now.getDate();
    const date = sameDay ? now : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12, 0, 0);
    setSheet({ mode: "log", editId: null, initial: { date, emoji: "", notes: "", location: null } });
  };

  const openEditSheet = (a: CalendarActivity) => {
    setSheet({
      mode: "edit",
      editId: a.id,
      initial: {
        date: new Date(a.activity_date),
        emoji: a.emoji || "",
        notes: a.notes || "",
        location: a.location_label
          ? {
              label: a.location_label,
              country: a.location_country ?? null,
              lat: a.location_lat ?? null,
              lng: a.location_lng ?? null,
            }
          : null,
      },
    });
  };

  useEffect(() => {
    if (sheet) setLastSheet({ mode: sheet.mode, initial: sheet.initial });
  }, [sheet]);

  // Deep-link handling: when a push notification is tapped, pushNotifications.ts
  // navigates here with an `action` param (see send-weekly-digest-push,
  // send-midweek-nudge-push, send-activation-nudge-push). React to it once,
  // then clear it so re-focusing this screen later doesn't repeat the action.
  useEffect(() => {
    const action = route.params?.action;
    if (!action) return;

    if (action === "openStats") {
      setTab("insights");
    } else if (action === "openLogDialog") {
      setTab("together");
      openLogSheet();
    } else if (action === "openQuestion") {
      // Does nothing visible while the flag is off (the card isn't mounted).
      setQuestionFocusToken((n) => n + 1);
    } else if (action === "openMoments") {
      // Same: nothing visible while the flag is off.
      setTab("together");
      setMomentsFocusToken((n) => n + 1);
    }

    navigation.setParams({ action: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.action]);

  if (checkingPartner) {
    return (
      <SafeAreaView style={[styles.screen, styles.centered]}>
        <Heart size={48} color={colors.primary} />
      </SafeAreaView>
    );
  }

  const previousYear = new Date().getFullYear() - 1;
  const isWithinFirstTwoWeeks = new Date().getMonth() === 0 && new Date().getDate() <= 14;
  const hasPreviousYearData = activities.some((a) => new Date(a.activity_date).getFullYear() === previousYear);

  const helloBlock = (
    <View style={styles.hello}>
      <Text style={styles.helloSub}>{format(new Date(), "EEEE d MMMM")}</Text>
      <Text style={styles.helloTitle}>You and {partnerName}</Text>
    </View>
  );

  const logNowButton = (
    <Pressable style={styles.logNowButton} onPress={openLogSheet} accessibilityRole="button">
      <Plus size={20} color={colors.primaryForeground} />
      <Text style={styles.logNowText}>Log Now</Text>
    </Pressable>
  );

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.topBar} edges={["top"]}>
        <View style={styles.topBarRow}>
          <View style={styles.brand}>
            <Heart size={22} color="#fff" fill="#fff" />
            <Text style={styles.brandText}>fiftytwoormore</Text>
          </View>
          <Pressable
            style={styles.topBarButton}
            onPress={() => navigation.navigate("Onboarding")}
            accessibilityRole="button"
            accessibilityLabel="How it works"
          >
            <Info size={20} color="#fff" />
          </Pressable>
        </View>
      </SafeAreaView>

      <View style={styles.body}>
        {tab === "us" ? (
          <ProfileScreen embedded onLeave={() => setTab("together")} />
        ) : (
          <ScrollView
            contentContainerStyle={styles.content}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          >
            {tab === "together" && (
              <>
            {hasPartner ? (
              <>
                {helloBlock}

                {hasPreviousYearData && isWithinFirstTwoWeeks && (
                  <Pressable style={styles.yirCard} onPress={() => navigation.navigate("YearInReview", { year: previousYear })}>
                    <View style={styles.avatarMedium}>
                      <Sparkles size={20} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.yirTitle}>Your {previousYear} Year in Review</Text>
                      <Text style={styles.mutedSmall}>Relive your highlights, streaks & favourite ways to connect ✨</Text>
                    </View>
                  </Pressable>
                )}

                {activities.length > 0 && (
                  <View style={styles.streakCard}>
                    <StreakCard activities={activities} />
                  </View>
                )}
              </>
            ) : inviteSenderName ? (
              <View style={styles.card}>
                <View style={styles.partnerRow}>
                  <View style={styles.avatarLarge}>
                    <Heart size={18} color="#fff" fill="#fff" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>{inviteSenderName} invited you! 💌</Text>
                    <Text style={styles.mutedSmall}>Confirm you want to connect on fiftytwoormore</Text>
                  </View>
                </View>

                <Pressable
                  style={[styles.primaryButton, sendingInvitation && styles.primaryButtonDisabled]}
                  onPress={handleConnectWithCode}
                  disabled={sendingInvitation}
                >
                  {sendingInvitation ? (
                    <ActivityIndicator color={colors.primaryForeground} />
                  ) : (
                    <Text style={styles.primaryButtonText}>Connect with {inviteSenderName}</Text>
                  )}
                </Pressable>
                <Pressable
                  onPress={() => {
                    setInviteSenderName(null);
                    setEnterCode("");
                  }}
                  style={styles.linkButton}
                >
                  <Text style={styles.linkText}>Not {inviteSenderName}? Use a different code</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.card}>
                <View style={styles.partnerRow}>
                  <View style={styles.avatarLarge}>
                    <Heart size={18} color="#fff" fill="#fff" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>Connect with Your Partner</Text>
                    <Text style={styles.mutedSmall}>Share your code or enter partner's code</Text>
                  </View>
                </View>

                <Text style={styles.fieldLabel}>Your Invitation Code</Text>
                {myInvitationCode ? (
                  <>
                    <Pressable style={styles.primaryButton} onPress={shareInvitationLink}>
                      <Text style={styles.primaryButtonText}>Share invite link</Text>
                    </Pressable>
                    <View style={styles.codeRow}>
                      <View style={styles.codeBox}>
                        <Text style={styles.codeText}>{myInvitationCode}</Text>
                      </View>
                      <Pressable style={styles.iconOutlineButton} onPress={copyInvitationCode}>
                        <Copy size={18} color={colors.foreground} />
                      </Pressable>
                    </View>
                    <Text style={styles.captionText}>
                      {invitationCreatedAt ? `Sent ${formatElapsed(invitationCreatedAt)} ago. ` : ""}
                      Tapping the link opens the app with your code already filled in - or share just the code
                      above if you'd rather.
                    </Text>
                  </>
                ) : (
                  <Pressable style={styles.primaryButton} onPress={generateInvitationCode} disabled={sendingInvitation}>
                    {sendingInvitation ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={styles.primaryButtonText}>Generate Code</Text>}
                  </Pressable>
                )}

                <View style={styles.dividerRow}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>Or</Text>
                  <View style={styles.dividerLine} />
                </View>

                <Text style={styles.fieldLabel}>Enter Partner's Code</Text>
                <View style={styles.codeRow}>
                  <TextInput
                    value={enterCode}
                    onChangeText={(t) => setEnterCode(t.toUpperCase())}
                    placeholder="ABC12345"
                    maxLength={8}
                    autoCapitalize="characters"
                    editable={!sendingInvitation}
                    style={[styles.input, styles.codeInput]}
                    placeholderTextColor={colors.mutedForeground}
                  />
                  <Pressable
                    style={[styles.primaryButton, styles.connectButton, (sendingInvitation || enterCode.length < 8) && styles.primaryButtonDisabled]}
                    onPress={handleConnectWithCode}
                    disabled={sendingInvitation || !enterCode || enterCode.length < 8}
                  >
                    {sendingInvitation ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={styles.primaryButtonText}>Connect</Text>}
                  </Pressable>
                </View>
                {checkingInvitePreview && <ActivityIndicator style={{ marginTop: spacing.sm }} />}
              </View>
            )}

            {!hasPartner && !inviteSenderName && (
              <View style={styles.hintCard}>
                <Text style={styles.cardTitle}>Waiting for partner, but you can start already.</Text>
                <Text style={styles.mutedSmall}>
                  fiftytwoormore is best used together with your partner, but you can start on your own right away. Log your first moment by
                  tapping "Log Now" below.
                </Text>
              </View>
            )}


            {hasPartner && threeThingsEnabled && userId && (
              <WeeklyQuestion
                userId={userId}
                refreshToken={questionRefreshToken}
                focusToken={questionFocusToken}
                onLogMoment={openLogSheet}
              />
            )}


                {logNowButton}

                <CalendarView
                  activities={activities}
                  currentUserId={userId ?? undefined}
                  onDelete={handleDeleteActivity}
                  onEdit={openEditSheet}
                  onLogDay={openLogSheetForDay}
                  moments={plannedMomentsEnabled ? moments : undefined}
                />
              </>
            )}

            {tab === "map" && (
              <>
                {hasPartner && helloBlock}
                <MapCard activities={activities} />
                {logNowButton}
                <ActivityMapView activities={activities} />
              </>
            )}

            {tab === "insights" && (
              <>
              {hasPartner && helloBlock}
              <InsightsCard activities={activities} />
              {logNowButton}
              <StatsView
                activities={activities}
                benchmarkOptIn={benchmarkOptIn}
                anniversary={anniversary}
                cohortData={cohortData}
                onViewYearInReview={(year) => navigation.navigate("YearInReview", { year })}
              />
              </>
            )}

            {/* The "Support our project" payment link was removed from the app: Apple treats a link that
                leads to an external payment page as an in-app purchase (App Review Guideline 3.1.1).
                It stays on the website only. */}
          </ScrollView>
        )}
      </View>

      <BottomBar active={tab} onChange={setTab} />

      <LogSheet
        visible={!!sheet}
        mode={(sheet ?? lastSheet).mode}
        initial={(sheet ?? lastSheet).initial}
        onSubmit={handleSheetSubmit}
        onClose={closeSheet}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  topBar: { backgroundColor: colors.foreground },
  topBarRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
  },
  brand: { flexDirection: "row", alignItems: "center", gap: 8 },
  brandText: { color: "#fff", fontSize: 18, fontWeight: "700" },
  topBarButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  body: { flex: 1 },
  hello: { gap: 0, paddingTop: 2, paddingHorizontal: 4 },
  helloTitle: { fontSize: 28, fontWeight: "700", color: colors.foreground, letterSpacing: -0.5 },
  helloSub: { fontSize: 14, color: colors.mutedForeground },
  streakCard: { gap: spacing.md },
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    alignItems: "center",
    justifyContent: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flex: 1,
  },
  headerIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#ffffff33",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "700",
  },
  headerRight: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  headerButton: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.primary + "33",
    padding: spacing.md,
    gap: spacing.sm,
  },
  partnerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  avatarLarge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarMedium: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary + "33",
    alignItems: "center",
    justifyContent: "center",
  },
  partnerText: {
    fontSize: 14,
    color: colors.foreground,
  },
  bold: {
    fontWeight: "700",
  },
  mutedSmall: {
    fontSize: 12,
    color: colors.mutedForeground,
    marginTop: 2,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.foreground,
  },
  yirCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.primary + "0d",
    borderWidth: 2,
    borderColor: colors.primary + "33",
    borderRadius: radius.md,
    padding: spacing.md,
  },
  yirTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.foreground,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.foreground,
  },
  codeRow: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "center",
  },
  codeBox: {
    flex: 1,
    backgroundColor: colors.primary + "0d",
    borderWidth: 2,
    borderColor: colors.primary + "33",
    borderRadius: radius.sm,
    paddingVertical: spacing.md,
    alignItems: "center",
  },
  codeText: {
    fontSize: 20,
    fontWeight: "700",
    color: colors.primary,
    letterSpacing: 2,
  },
  iconOutlineButton: {
    width: 44,
    height: 44,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  captionText: {
    fontSize: 11,
    color: colors.mutedForeground,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.primary + "33",
  },
  dividerText: {
    fontSize: 11,
    color: colors.mutedForeground,
    textTransform: "uppercase",
  },
  input: {
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.foreground,
  },
  codeInput: {
    flex: 1,
    textAlign: "center",
    fontSize: 16,
    letterSpacing: 2,
  },
  connectButton: {
    width: 110,
  },
  hintCard: {
    backgroundColor: colors.primary + "0d",
    borderWidth: 2,
    borderColor: colors.primary + "1a",
    borderRadius: radius.md,
    padding: spacing.md,
  },
  logNowButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    backgroundColor: colors.primary,
    borderRadius: 16,
    height: 48,
  },
  logNowText: {
    color: colors.primaryForeground,
    fontWeight: "700",
    fontSize: 16,
  },
  toggleRow: {
    flexDirection: "row",
    gap: spacing.xs,
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.primary + "1a",
    borderRadius: radius.md,
    padding: 4,
  },
  toggleButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  toggleButtonActive: {
    backgroundColor: colors.primary,
  },
  toggleText: {
    fontSize: 13,
    color: colors.foreground,
  },
  toggleTextActive: {
    color: colors.primaryForeground,
    fontWeight: "600",
  },
  adminTabRow: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  adminTab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 999,
    backgroundColor: colors.muted,
  },
  adminTabActive: {
    backgroundColor: colors.primary + "1a",
  },
  adminTabText: {
    fontSize: 12,
    color: colors.mutedForeground,
  },
  adminTabTextActive: {
    color: colors.primary,
    fontWeight: "600",
  },
  footer: {
    alignItems: "center",
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerText: {
    fontSize: 11,
    color: colors.mutedForeground,
  },
  footerLink: {
    textDecorationLine: "underline",
    marginTop: 2,
  },
  modalContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalContent: {
    padding: spacing.lg,
    paddingTop: spacing.xl,
    gap: spacing.sm,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: colors.foreground,
    marginBottom: spacing.sm,
  },
  dateTimeRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  primaryButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.sm,
    paddingVertical: spacing.md,
    alignItems: "center",
  },
  primaryButtonDisabled: {
    opacity: 0.5,
  },
  primaryButtonText: {
    color: colors.primaryForeground,
    fontWeight: "600",
  },
  linkButton: {
    alignItems: "center",
    paddingVertical: spacing.sm,
  },
  linkText: {
    fontSize: 13,
    color: colors.mutedForeground,
  },
  cancelButton: {
    alignItems: "center",
    paddingVertical: spacing.md,
    marginBottom: spacing.xl,
  },
  cancelButtonText: {
    color: colors.mutedForeground,
  },
});
