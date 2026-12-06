// Weekly streaks, counted in calendar weeks (Monday to Sunday). Same rule as the Insights tab:
// a streak is consecutive weeks with at least one logged moment, and it is still alive if the
// last logged week is this week or last week.
import { differenceInDays, startOfWeek } from "date-fns";

export function calculateStreaks(activities: { activity_date: string }[]): {
  currentStreak: number;
  longestStreak: number;
} {
  if (activities.length === 0) return { currentStreak: 0, longestStreak: 0 };

  const uniqueWeeks = Array.from(
    new Set(activities.map((a) => startOfWeek(new Date(a.activity_date), { weekStartsOn: 1 }).getTime())),
  )
    .map((time) => new Date(time))
    .sort((a, b) => a.getTime() - b.getTime());

  if (uniqueWeeks.length === 0) return { currentStreak: 0, longestStreak: 0 };

  let longestStreak = 1;
  let run = 1;
  for (let i = 1; i < uniqueWeeks.length; i++) {
    const weeksDiff = Math.round(differenceInDays(uniqueWeeks[i], uniqueWeeks[i - 1]) / 7);
    if (weeksDiff === 1) {
      run++;
      longestStreak = Math.max(longestStreak, run);
    } else {
      run = 1;
    }
  }

  const currentWeekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
  let currentStreak = 0;
  const lastActivityWeek = uniqueWeeks[uniqueWeeks.length - 1];
  const weeksFromLast = Math.round(differenceInDays(currentWeekStart, lastActivityWeek) / 7);
  if (weeksFromLast <= 1) {
    currentStreak = 1;
    for (let i = uniqueWeeks.length - 2; i >= 0; i--) {
      const weeksDiff = Math.round(differenceInDays(uniqueWeeks[i + 1], uniqueWeeks[i]) / 7);
      if (weeksDiff === 1) currentStreak++;
      else break;
    }
  }

  return { currentStreak, longestStreak };
}

/** The yearly goal: 52 moments, then 104 (x2), 156 (x3) and so on. */
export function yearGoal(yearCount: number): {
  goal: number;
  multiplier: number;
  completedTiers: number;
  progressInTier: number;
} {
  const goal = Math.ceil(yearCount / 52) * 52 || 52;
  const previous = goal - 52;
  return {
    goal,
    multiplier: Math.floor(yearCount / 52) + 1,
    completedTiers: Math.floor(yearCount / 52),
    progressInTier: Math.min(1, Math.max(0, (yearCount - previous) / 52)),
  };
}
