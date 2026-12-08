// Planned moments (BACKLOG.md Ticket 18): the pure parts. Dates are plain "YYYY-MM-DD"
// strings in the couple's own calendar, exactly as the database sends them, and are never
// turned into instants, so no timezone can move a plan to another day.
import { format } from "date-fns";

export interface MomentItem {
  id: string;
  date: string;
  confirmed: boolean;
  completed: boolean;
  /** Optional short note written when planning (max NOTE_MAX characters). */
  note?: string | null;
}

export const NOTE_MAX = 140;

export interface MomentsState {
  enabled: boolean;
  has_couple?: boolean;
  today?: string;
  week_start?: string;
  last_day?: string;
  next_week_open?: boolean;
  max_per_week?: number;
  remaining_this_week?: number;
  remaining_next_week?: number;
  mine?: MomentItem[];
  partner?: MomentItem[];
  partner_name?: string | null;
}

/** "2026-12-03" -> local midnight on that calendar day. */
export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, n: number): string {
  const dt = parseDay(day);
  dt.setDate(dt.getDate() + n);
  return format(dt, "yyyy-MM-dd");
}

/** "Today", "Tomorrow", or "Thu 3 Dec". */
export function dayLabel(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  return format(parseDay(day), "EEE d MMM");
}

/** Screen-reader text: "Thursday 3 December". */
export function dayLabelLong(day: string): string {
  return format(parseDay(day), "EEEE d MMMM");
}

export interface DayOption {
  date: string;
  weekday: string; // "Thu"
  dayOfMonth: string; // "3"
  week: "this" | "next";
  taken: boolean; // I already have a plan that day
  full: boolean; // that calendar week already has three of mine
}

/**
 * The days that can be picked: from today to the last day the server allows.
 * `moving` is the plan being moved (if any): its own day does not count as taken, and moving
 * within the same week does not use up another slot.
 */
export function dayOptions(state: MomentsState, moving?: MomentItem | null): DayOption[] {
  if (!state.today || !state.week_start || !state.last_day) return [];
  const mine = state.mine ?? [];
  const nextMonday = addDays(state.week_start, 7);
  const weekOf = (d: string): "this" | "next" => (d < nextMonday ? "this" : "next");
  const options: DayOption[] = [];
  for (let d = state.today; d <= state.last_day; d = addDays(d, 1)) {
    const week = weekOf(d);
    const remaining = week === "this" ? state.remaining_this_week ?? 0 : state.remaining_next_week ?? 0;
    const sameWeekMove = !!moving && weekOf(moving.date) === week;
    options.push({
      date: d,
      weekday: format(parseDay(d), "EEE"),
      dayOfMonth: format(parseDay(d), "d"),
      week,
      taken: mine.some((m) => m.date === d && m.id !== moving?.id),
      full: remaining <= 0 && !sameWeekMove,
    });
  }
  return options;
}

/** Date and time to pre-fill in the log dialog for "It happened": the planned day, at the time it is now. Never in the future. */
export function prefillDate(plannedDay: string, now: Date): Date {
  const p = parseDay(plannedDay);
  p.setHours(now.getHours(), now.getMinutes(), 0, 0);
  return p.getTime() > now.getTime() ? now : p;
}

export type MomentErrorKind = "limit" | "date" | "taken" | "gone" | "disabled" | "other";

/** Sorts a database error message into what the app should say. */
export function momentErrorKind(message: string | undefined | null): MomentErrorKind {
  const m = message ?? "";
  if (m.includes("limit_reached")) return "limit";
  if (m.includes("date_not_allowed") || m.includes("invalid_date") || m.includes("moment_passed")) return "date";
  if (m.includes("already_planned")) return "taken";
  if (m.includes("moment_not_found") || m.includes("already_completed")) return "gone";
  if (m.includes("feature_disabled") || m.includes("no_couple")) return "disabled";
  return "other";
}
