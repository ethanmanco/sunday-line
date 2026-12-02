// An Instagram story poster of this Sunday's line (13.12): the line's roads
// drawn in their real shapes, numbered, with their names and miles and a
// small sundayline.app. Drawn on the phone; nothing is sent anywhere until
// the member shares the picture themselves.

import type { RouteStop } from "./dayRoute";
import { decodePolyline } from "./polyline";

type LL = [number, number];
type XY = [number, number];

export const STORY = { width: 1080, height: 1920 };

const BG = "#101318";
const PANEL = "#171b22";
const LINE = "#272d37";
const TEXT = "#e8ebef";
const DIM = "#9aa3ae";
const ROAD = ["#fbd44c", "#f5a524", "#f27d3b", "#e05a62", "#c2448f", "#9a3290"];

/**
 * Every stop's shape in one box, keeping their real places and shapes
 * (equirectangular, scaled by latitude). Each stop's points, in driving order.
 */
export function layout(stops: RouteStop[], box: { x: number; y: number; w: number; h: number }): XY[][] {
  const lines: LL[][] = stops.map((s) => {
    const pts = (s.line ? decodePolyline(s.line) : [s.start, s.end]) as LL[];
    return s.reversed ? [...pts].reverse() : pts;
  });
  const all = lines.flat();
  if (!all.length) return lines.map(() => []);
  const lat0 = all.reduce((a, c) => a + c[1], 0) / all.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xs = all.map((c) => c[0] * k);
  const ys = all.map((c) => -c[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min(box.w / Math.max(maxX - minX, 1e-9), box.h / Math.max(maxY - minY, 1e-9));
  const ox = box.x + (box.w - (maxX - minX) * s) / 2;
  const oy = box.y + (box.h - (maxY - minY) * s) / 2;
  return lines.map((pts) => pts.map((c): XY => [ox + (c[0] * k - minX) * s, oy + (-c[1] - minY) * s]));
}

/** "Sunday, Dec 6" from "2026-12-06". */
function dayLabel(sunday: string): string {
  return new Date(`${sunday}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
}

/** Cut text to fit a width, with an ellipsis. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

export interface PosterFonts {
  display: string;
  body: string;
}

export function drawPoster(ctx: CanvasRenderingContext2D, stops: RouteStop[], sunday: string, place: string | null, fonts: PosterFonts): void {
  const { width: W, height: H } = STORY;
  const pad = 72;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);

  // Brand, kept below the top 220 px that a story's own bar covers.
  let y = 250;
  const grad = ctx.createLinearGradient(pad, 0, pad + 72, 0);
  grad.addColorStop(0, "#9a3290");
  grad.addColorStop(0.55, "#f27d3b");
  grad.addColorStop(1, "#fbd44c");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(pad, y - 34, 72, 38, 5);
  ctx.fill();
  ctx.fillStyle = TEXT;
  ctx.font = `700 52px ${fonts.display}`;
  ctx.letterSpacing = "7px";
  ctx.fillText("SUNDAY LINE", pad + 96, y);
  ctx.letterSpacing = "0px";

  y += 120;
  ctx.font = `700 112px ${fonts.display}`;
  ctx.fillText("This Sunday’s line", pad, y);
  y += 64;
  ctx.fillStyle = DIM;
  ctx.font = `500 44px ${fonts.body}`;
  ctx.fillText(fit(ctx, [dayLabel(sunday), place && `near ${place}`].filter(Boolean).join(" · "), W - 2 * pad), pad, y);

  // The roads, in their real shapes, as big as the list below leaves room for.
  const shown = stops.slice(0, 6);
  const rowH = 84;
  const listTop = H - 430 - (shown.length + (stops.length > shown.length ? 1 : 0)) * rowH;
  const box = { x: pad + 40, y: y + 70, w: W - 2 * pad - 80, h: 0 };
  box.h = Math.min(640, listTop - 110 - box.y);
  ctx.fillStyle = PANEL;
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(pad, box.y - 40, W - 2 * pad, box.h + 80, 28);
  ctx.fill();
  ctx.stroke();
  const lines = layout(stops, box);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Faint dashes between roads: the way from one to the next, not to scale.
  ctx.setLineDash([4, 18]);
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 5;
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1][lines[i - 1].length - 1];
    const b = lines[i][0];
    if (!a || !b) continue;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  lines.forEach((pts, i) => {
    if (pts.length < 2) return;
    ctx.strokeStyle = ROAD[i % ROAD.length];
    ctx.shadowColor = ROAD[i % ROAD.length];
    ctx.shadowBlur = 18;
    ctx.lineWidth = 11;
    ctx.beginPath();
    pts.forEach(([px, py], j) => (j ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.stroke();
  });
  ctx.shadowBlur = 0;
  lines.forEach((pts, i) => {
    const p = pts[0];
    if (!p) return;
    dot(ctx, p, i, fonts);
  });

  // The list.
  y = listTop + 50;
  shown.forEach((s, i) => {
    dot(ctx, [pad + 30, y - 16], i, fonts);
    ctx.fillStyle = TEXT;
    ctx.font = `700 50px ${fonts.display}`;
    const miles = `${s.miles.toFixed(1)} mi`;
    ctx.textAlign = "right";
    ctx.fillStyle = DIM;
    ctx.font = `500 38px ${fonts.body}`;
    ctx.fillText(miles, W - pad, y);
    const mw = ctx.measureText(miles).width;
    ctx.textAlign = "left";
    ctx.fillStyle = TEXT;
    ctx.font = `700 50px ${fonts.display}`;
    ctx.fillText(fit(ctx, s.name, W - 2 * pad - 90 - mw - 24), pad + 80, y);
    y += rowH;
  });
  if (stops.length > shown.length) {
    ctx.fillStyle = DIM;
    ctx.font = `500 36px ${fonts.body}`;
    ctx.fillText(`and ${stops.length - shown.length} more`, pad + 80, y - rowH / 3);
  }

  // Footer, above the bottom 230 px a story's reply bar covers.
  const total = stops.reduce((a, s) => a + s.miles, 0);
  ctx.fillStyle = DIM;
  ctx.font = `500 40px ${fonts.body}`;
  ctx.textAlign = "center";
  ctx.fillText(`${stops.length} ${stops.length === 1 ? "road" : "roads"} · ${Math.round(total)} mi of good road`, W / 2, H - 330);
  ctx.fillStyle = TEXT;
  ctx.font = `700 60px ${fonts.display}`;
  ctx.letterSpacing = "3px";
  ctx.fillText("sundayline.app", W / 2, H - 250);
  ctx.letterSpacing = "0px";
  ctx.textAlign = "left";
}

function dot(ctx: CanvasRenderingContext2D, [x, y]: XY, i: number, fonts: PosterFonts) {
  ctx.fillStyle = ROAD[i % ROAD.length];
  ctx.beginPath();
  ctx.arc(x, y, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1a1306";
  ctx.font = `700 38px ${fonts.display}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(i + 1), x, y + 2);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

/** The poster as a PNG file, ready to share. */
export async function posterFile(stops: RouteStop[], sunday: string, place: string | null): Promise<File> {
  const css = getComputedStyle(document.body);
  const fonts = {
    display: css.getPropertyValue("--font-display").trim() || "sans-serif",
    body: css.getPropertyValue("--font-body").trim() || "sans-serif",
  };
  await Promise.all([
    document.fonts.load(`700 60px ${fonts.display}`),
    document.fonts.load(`500 40px ${fonts.body}`),
  ]).catch(() => {});
  const canvas = document.createElement("canvas");
  canvas.width = STORY.width;
  canvas.height = STORY.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  drawPoster(ctx, stops, sunday, place, fonts);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob) throw new Error("No picture");
  return new File([blob], `sunday-line-${sunday}.png`, { type: "image/png" });
}

