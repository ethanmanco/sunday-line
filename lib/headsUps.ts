// Heads-ups (11.39): short-lived notes on the map about something on a road
// right now. They end by themselves; "Still there" keeps one going and two
// "Gone" votes (or the poster) end it early. Shown without who posted them.

import { getSupabase } from "./supabase";

export type HeadsUpKind = "police" | "crash" | "stalled" | "debris" | "spill" | "animal" | "work" | "flooding";

export interface HeadsUp {
  id: string;
  kind: HeadsUpKind;
  lng: number;
  lat: number;
  note: string | null;
  created_at: string;
  expires_at: string;
  still_count: number;
  mine: boolean;
}

export const HEADS_UP_LABEL: Record<HeadsUpKind, string> = {
  police: "Police",
  crash: "Crash",
  stalled: "Stalled car",
  debris: "Something on the road",
  spill: "Oil or spill",
  animal: "Animal",
  work: "Road work",
  flooding: "Flooding",
};

/** How long each kind lasts before it needs a "still there" (matches the database). */
export const HEADS_UP_LIFE: Record<HeadsUpKind, string> = {
  police: "1 hour",
  animal: "1 hour",
  crash: "2 hours",
  stalled: "2 hours",
  debris: "3 hours",
  spill: "4 hours",
  work: "12 hours",
  flooding: "12 hours",
};

export const HEADS_UP_KINDS = Object.keys(HEADS_UP_LABEL) as HeadsUpKind[];

export const HEADS_UP_COLOR: Record<HeadsUpKind, string> = {
  police: "#7aa5f5",
  crash: "#f0666a",
  stalled: "#f5ad4e",
  debris: "#fbd44c",
  spill: "#b79cf5",
  animal: "#74cc9f",
  work: "#f58a4b",
  flooding: "#5bbcf0",
};
export const HEADS_UP_INK = "#111317";

/** What's drawn on each sign, on a 24 by 24 grid: lines, or a solid shape. */
export const HEADS_UP_GLYPH: Record<HeadsUpKind, { d: string; fill?: boolean }> = {
  police: { d: "M12 3.5 19 6v5.5c0 4.3-2.9 7.4-7 9-4.1-1.6-7-4.7-7-9V6z" },
  crash: { d: "M12 2.5l2.2 5.3 5.3-2-2.3 5.2 4.8 3-5.5 1.1.4 5.9L12 17.3 7.1 21l.4-5.9L2 14l4.8-3L4.5 5.8l5.3 2z", fill: true },
  stalled: { d: "M4 16.5v-4L6.5 6.5h11l2.5 6v4zM4 12.5h16M7 16.5v2.5M17 16.5v2.5" },
  debris: { d: "M12 3.5 19.5 7.7v8.6L12 20.5l-7.5-4.2V7.7zM4.5 7.7 12 12l7.5-4.3M12 12v8.5" },
  spill: { d: "M12 2.5c3.8 4.7 6.5 8 6.5 11.5a6.5 6.5 0 0 1-13 0c0-3.5 2.7-6.8 6.5-11.5z", fill: true },
  animal: { d: "M7.7 10.5a2.2 2.6 0 1 1-4.4 0 2.2 2.6 0 1 1 4.4 0zM11.6 6.2a2.2 2.7 0 1 1-4.4 0 2.2 2.7 0 1 1 4.4 0zM16.8 6.2a2.2 2.7 0 1 1-4.4 0 2.2 2.7 0 1 1 4.4 0zM20.7 10.5a2.2 2.6 0 1 1-4.4 0 2.2 2.6 0 1 1 4.4 0zM12 11.5c3 0 5.6 3.5 5.6 6 0 2-1.6 2.8-3.1 2.5-1.7-.4-3.3-.4-5 0-1.5.3-3.1-.5-3.1-2.5 0-2.5 2.6-6 5.6-6z", fill: true },
  work: { d: "M12 3.5 17.5 19h-11zM3.5 19.5h17M9.7 10h4.6M8.1 14.5h7.8" },
  flooding: { d: "M3 8c2.3-2.4 3.7-2.4 6 0s3.7 2.4 6 0 3.7-2.4 6 0M3 15.5c2.3-2.4 3.7-2.4 6 0s3.7 2.4 6 0 3.7-2.4 6 0" },
};

/** Map icon id for a kind. */
export const headsUpIconId = (k: HeadsUpKind) => `hu-${k}`;

/** Draws a heads-up icon, 2x for sharp phones: a road sign's diamond in the kind's color with a drawing of what it is (plan 108). */
export function headsUpIcon(id: string): ImageData | null {
  if (!id.startsWith("hu-") || typeof document === "undefined") return null;
  const kind = id.slice(3) as HeadsUpKind;
  if (!(kind in HEADS_UP_COLOR)) return null;
  const S = 72;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  if (!g) return null;
  g.translate(S / 2, S / 2);
  g.save();
  g.rotate(Math.PI / 4);
  g.beginPath();
  g.roundRect(-23, -23, 46, 46, 11);
  g.fillStyle = HEADS_UP_COLOR[kind];
  g.fill();
  g.lineWidth = 3.5;
  g.strokeStyle = HEADS_UP_INK;
  g.stroke();
  g.restore();
  const { d, fill } = HEADS_UP_GLYPH[kind];
  g.scale(1.5, 1.5);
  g.translate(-12, -12);
  g.lineCap = g.lineJoin = "round";
  g.lineWidth = fill ? 0.8 : 2.3;
  g.strokeStyle = g.fillStyle = HEADS_UP_INK;
  const p = new Path2D(d);
  if (fill) g.fill(p);
  g.stroke(p);
  return g.getImageData(0, 0, S, S);
}

/** Live heads-ups in a box (empty if accounts are off or offline). */
export async function loadHeadsUps(b: [number, number, number, number]): Promise<HeadsUp[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb.rpc("live_heads_ups", { w: b[0], s: b[1], e: b[2], n: b[3] });
  if (error) return [];
  return (data as HeadsUp[] | null) ?? [];
}

export async function addHeadsUp(kind: HeadsUpKind, ll: [number, number], note: string): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return "Accounts aren't set up on this site.";
  const { error } = await sb.rpc("add_heads_up", { p_kind: kind, p_lng: ll[0], p_lat: ll[1], p_note: note.trim() || null });
  if (!error) return null;
  if (error.code === "54000") return "That's the limit for today.";
  return "Couldn't post it. Check your connection and try again.";
}

export async function voteHeadsUp(id: string, stillThere: boolean): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { error } = await sb.rpc("vote_heads_up", { p_id: id, p_still_there: stillThere });
  return !error;
}
