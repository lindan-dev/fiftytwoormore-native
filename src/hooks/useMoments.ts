// Planned moments for the calendar (Ticket 18, v1.1). The rules all live in the database
// (migration 0007); this hook only loads moments_state() and sends the four actions. A plan is
// a day plus an optional short note (max 140 characters, set when planning). Partner can only confirm. Nothing here says
// "missed": plans whose day has passed are never shown.
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState } from "react-native";
import { supabase } from "../integrations/supabase/client";
import { invokeFunction } from "../lib/supabaseFunctions";
import { reportError } from "../lib/monitoring";
import { useAnalytics } from "./useAnalytics";
import { momentErrorKind, NOTE_MAX, type MomentItem, type MomentsState } from "../lib/plannedMoments";

export interface DayMoment extends MomentItem {
  mine: boolean;
}

export interface MomentsApi {
  enabled: boolean;
  today: string | null;
  lastDay: string | null;
  partnerName: string;
  busy: boolean;
  /** Plans (mine and partner's) that are still ahead, keyed "YYYY-MM-DD". */
  byDay: Record<string, DayMoment[]>;
  plan: (day: string, note?: string) => Promise<void>;
  confirm: (m: DayMoment) => Promise<void>;
  remove: (m: DayMoment) => Promise<void>;
  /** Marks my plan for that day as done once a moment has been logged on it. */
  completeForDay: (day: string) => Promise<void>;
  reload: () => Promise<void>;
}

export function useMoments(active: boolean, refreshToken: number): MomentsApi {
  const { track } = useAnalytics();
  const [state, setState] = useState<MomentsState | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    if (!active) return;
    const { data, error } = await supabase.rpc("moments_state");
    if (error) {
      reportError(error, { flow: "moments_state" });
      return;
    }
    setState(data as unknown as MomentsState);
  }, [active]);

  useEffect(() => {
    if (!active) {
      setState(null);
      return;
    }
    load();
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") load();
    });
    return () => sub.remove();
  }, [active, load]);

  useEffect(() => {
    if (refreshToken > 0) load();
  }, [refreshToken, load]);

  const fail = async (error: { message?: string }, flow: string) => {
    const kind = momentErrorKind(error.message);
    if (kind === "limit") Alert.alert("That's three for this week", "Keeping it to three leaves room for the unplanned ones too.");
    else if (kind === "taken") Alert.alert("Already planned", "You already have something planned that day.");
    else if (kind === "date" || kind === "gone") Alert.alert("That one has changed", "The calendar has been refreshed.");
    else if (kind === "other") {
      reportError(error, { flow });
      Alert.alert("Couldn't save", "Please try again.");
      return;
    }
    await load();
  };

  /** One action at a time, so a double tap can't send two. */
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

  const plan = (day: string, note?: string) =>
    run(async () => {
      const clean = (note ?? "").trim().slice(0, NOTE_MAX);
      // p_note is only sent when there is one, so a plan without a note works the same as before.
      const { data, error } = await supabase.rpc("plan_moment", clean ? { p_date: day, p_note: clean } : { p_date: day });
      if (error) return fail(error, "plan_moment");
      track("moment_planned", {});
      await load();
      const id = (data as unknown as { id?: string } | null)?.id;
      if (id) tell(id, "planned");
    });

  const confirm = (m: DayMoment) =>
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

  const remove = (m: DayMoment) =>
    run(async () => {
      const { error } = await supabase.rpc("remove_moment", { p_id: m.id });
      if (error) return fail(error, "remove_moment");
      track("moment_removed", {});
      await load();
    });

  const today = state?.enabled && state.has_couple ? state.today ?? null : null;

  const byDay: Record<string, DayMoment[]> = {};
  if (today) {
    const add = (items: MomentItem[] | undefined, mine: boolean) =>
      (items ?? []).forEach((m) => {
        if (m.completed || m.date < today) return;
        (byDay[m.date] ??= []).push({ ...m, mine });
      });
    add(state?.mine, true);
    add(state?.partner, false);
  }

  const completeForDay = async (day: string) => {
    const mine = (byDay[day] ?? []).find((m) => m.mine);
    if (!mine) return;
    const { error } = await supabase.rpc("complete_moment", { p_id: mine.id });
    if (error) reportError(error, { flow: "complete_moment" });
    else track("moment_completed", {});
    await load();
  };

  return {
    enabled: !!today,
    today,
    lastDay: state?.last_day ?? null,
    partnerName: state?.partner_name || "Your partner",
    busy,
    byDay,
    plan,
    confirm,
    remove,
    completeForDay,
    reload: load,
  };
}
