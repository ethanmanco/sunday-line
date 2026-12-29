/** Dates and "time ago" text, in one place (13.20). */

/** Short relative time: "now", "5m", "3h", "2d", or a date. Chats and the admin page. */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = (now - new Date(iso).getTime()) / 1000;
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString();
}

/** "just now", "5m ago", "3h ago", "2d ago", or "on 11/2/2026". */
export function agoWords(iso: string, now = Date.now()): string {
  const t = timeAgo(iso, now);
  if (t === "now") return "just now";
  return /^\d+[mhd]$/.test(t) ? `${t} ago` : `on ${t}`;
}

/** "just now", "12 min ago", "2 hr ago". Heads-ups and notifications. */
export function minutesAgo(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  return `${Math.round(min / 60)} hr ago`;
}

/** "Sunday, Dec 6" from "2026-12-06". */
export function sundayLabel(sunday: string): string {
  return new Date(`${sunday}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

/** The date in Central time, the stats' day (11.72): "2026-12-03". */
export function statsDay(at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(at);
}

/** "9:41 AM", on the reader's clock. */
export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** When a chat picks up again after a break of an hour or more, the time goes above it (plan 105). */
export function chatBreak(before: string | undefined, at: string): boolean {
  return !before || new Date(at).getTime() - new Date(before).getTime() >= 3600_000;
}

/** The day over a chat's break: "Today", "Yesterday", "Monday", "Mon, Dec 14", or "Dec 14, 2025". */
export function chatDay(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(at)) / 86400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return at.toLocaleDateString("en-US", { weekday: "long" });
  if (at.getFullYear() === now.getFullYear()) return at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
