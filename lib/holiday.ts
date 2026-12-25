/**
 * The days people drive to see family, and drive home again (plan 158): what
 * the app says about it, by the date where they are. Null the rest of the year.
 */
export interface Holiday {
  kind: "hat" | "home";
  /** On the way to the trip page, in the list. */
  title: string;
  /** On the pill when the app opens. */
  short: string;
}

const THERE: Holiday = { kind: "hat", title: "Seeing family?", short: "Seeing family? Take the good roads" };
const BACK: Holiday = { kind: "home", title: "Heading home?", short: "Heading home? Take the good roads" };

export function holidayOn(ms: number): Holiday | null {
  const d = new Date(ms), day = (d.getMonth() + 1) * 100 + d.getDate();
  return day >= 1223 && day <= 1225 ? THERE : day >= 1226 || day <= 102 ? BACK : null;
}
