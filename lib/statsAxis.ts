/** Where the stats chart puts its lines and labels (plan 111). */
import { addDays, shortDay, type StatsGroup } from "./statsDates";

/** Whole-number steps up the side: 0 to a round top, at most `count` of them. */
export function niceAxis(max: number, count: number): number[] {
  const most = Math.max(1, max);
  for (let p = 1; ; p *= 10) {
    for (const k of [1, 2, 2.5, 5]) {
      const step = k * p;
      if (step % 1 === 0 && Math.ceil(most / step) <= count) {
        return Array.from({ length: Math.ceil(most / step) + 1 }, (_, i) => i * step);
      }
    }
  }
}

export const isWeekend = (iso: string) => [0, 6].includes(new Date(`${iso.slice(0, 10)}T12:00:00Z`).getUTCDay());

const hourWord = (h: number) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });

/** Labels along the bottom, as many as fit when each bucket is `slot` pixels wide. */
export function axisTicks(days: string[], group: StatsGroup, slot: number): { i: number; label: string }[] {
  const all = days.map((day, i) => ({ day, i }));
  if (group === "hour") {
    const perDay = slot * 24;
    // Hours when they fit; the date stands in for midnight once there's more than one day.
    const every = [1, 2, 3, 6, 12].find((k) => k * slot >= 52) ?? 24;
    const step = every === 24 ? Math.ceil(60 / perDay) : 1;
    const many = days.length > 24;
    return all
      .filter(({ day, i }) => Number(day.slice(11, 13)) % every === 0 && (every < 24 || Math.floor(i / 24) % step === 0))
      .map(({ day, i }) => {
        const h = Number(day.slice(11, 13));
        return { i, label: many && h === 0 ? shortDay(day.slice(0, 10)) : hourWord(h) };
      });
  }
  const steps = group === "day" ? [1, 2, 7, 14, 28, 56, 112, 364] : [1, 2, 3, 6, 12, 24, 48];
  const step = steps.find((k) => k * slot >= 62) ?? steps[steps.length - 1];
  // Counted back from the newest, so today always has its label.
  return all
    .filter(({ i }) => (days.length - 1 - i) % step === 0)
    .map(({ day, i }) => ({
      i,
      label: group === "month"
        ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", " '")
        : group === "day" && step === 1 && slot >= 92 ? `${weekday(day)}, ${shortDay(day)}` : shortDay(day),
    }));
}

/** A bucket's name in the pop-up: "Tue, Dec 22", "Dec 14 to Dec 20", "Dec 22, 3 PM to 4 PM". */
export function bucketTitle(iso: string, group: StatsGroup): string {
  if (group === "hour") {
    const h = Number(iso.slice(11, 13));
    return `${shortDay(iso.slice(0, 10))}, ${hourWord(h)} to ${hourWord((h + 1) % 24)}`;
  }
  if (group === "week") return `${shortDay(iso)} to ${shortDay(addDays(iso, 6))}`;
  if (group === "month") return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  return `${weekday(iso)}, ${shortDay(iso)}`;
}
