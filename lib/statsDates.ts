/** Dates for the admin stats page: labels and day math on "YYYY-MM-DD" (13.20). */

export type StatsGroup = "hour" | "day" | "week" | "month";

export function shortDay(iso: string, withYear = false) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC",
  });
}

/** "2026-11-24T15:00" as "Nov 24, 3 PM" (11.74). */
export function hourLabel(iso: string) {
  const h = Number(iso.slice(11, 13));
  return `${shortDay(iso.slice(0, 10))}, ${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
}

/** The longest window that can be grouped by the hour. */
export const HOUR_MAX_DAYS = 14;

export function bucketLabel(iso: string, group: StatsGroup) {
  if (group === "hour") return hourLabel(iso);
  if (group === "month") {
    return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  }
  return group === "week" ? `the week of ${shortDay(iso)}` : shortDay(iso);
}

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
