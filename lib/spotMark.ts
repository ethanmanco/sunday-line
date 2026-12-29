/**
 * How a saved place looks, on the map and in lists (plan 116): a round glass
 * button with a drawing of what the place is, ringed in its owners' colors
 * (11.48), the ring split evenly when there are several. Zoomed out it's a
 * small ring. A saved road gets the same mark halfway along. A route's roads
 * get the same button with their number in it, ringed in amber (plan 124).
 */
import type { ExpressionSpecification, FilterSpecification, LayerSpecification } from "maplibre-gl";
import { GROUP_COLORS, lightShade, MINE_COLOR, PUBLIC_COLOR, type Spot, type SpotCategory } from "./spots";

export type MarkKind = SpotCategory | "road";

/** Drawings on a 24 by 24 grid. `d` is a line, `fill` is solid. */
export const MARK_GLYPH: Record<MarkKind, { d?: string; fill?: string; width?: number }> = {
  meetup: { d: "M6 21.5V4", fill: "M6 4.2c4-2 7.5 2 12.5 0v9c-5 2-8.5-2-12.5 0z" },
  scenic: { fill: "M1.8 19.5 9 6.5l4.3 7.6 2.2-3.6 6.7 9z" },
  food: { d: "M7.2 3v5.6a2.3 2.3 0 0 0 4.6 0V3M9.5 3v18.5M17 21.5V3c-2.2 1.2-3.2 4.5-3.2 8.5H17" },
  gas: { d: "M4.8 21V5.2a1.7 1.7 0 0 1 1.7-1.7h5.8A1.7 1.7 0 0 1 14 5.2V21M3 21h12.8M7.3 6.8h4.2v3.6H7.3zM14 12.5h1.7a1.6 1.6 0 0 1 1.6 1.6v2.7a1.6 1.6 0 0 0 3.2 0V9.2L17.5 6" },
  parking: { d: "M8 20.5V4h5.3a4.9 4.9 0 0 1 0 9.8H8", width: 3.2 },
  track: { d: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M9.7 12a2.3 2.3 0 1 0 4.6 0 2.3 2.3 0 1 0-4.6 0M3.3 11.2l6.5.5M20.7 11.2l-6.5.5M12 14.3V21" },
  other: { fill: "M12 2.8l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4L12 17.2l-5.7 3.2 1.2-6.4L2.8 9.5l6.4-.8z" },
  road: { d: "M8.3 3.5 3.8 20.5M15.7 3.5l4.5 17M12 3.8V7M12 10.3v3.4M12 17v3.5" },
};

export const markKind = (s: Pick<Spot, "kind" | "category">): MarkKind => (s.kind === "road" ? "road" : s.category ?? "other");

/** An owner color as a map expression, darker on light maps. */
export function ownerColor(light: boolean): ExpressionSpecification {
  if (!light) return ["get", "color"];
  const all = [...new Set<string>([MINE_COLOR, PUBLIC_COLOR, ...GROUP_COLORS])];
  return ["match", ["get", "color"], ...all.flatMap((c) => [c, lightShade(c)]), "#5b6470"] as unknown as ExpressionSpecification;
}

/** Drawn at 3x, so they're crisp on every screen. */
export const MARK_RATIO = 3;
const R = 14.5;

/** The app's amber, a little deeper where it's a thin ring on white. */
const STOP_RING = { d: "#f5a524", l: "#e08e00" };

/** Writes a number with its ink, not its line box, in the middle of (0, 0), whatever the font. */
function centered(g: CanvasRenderingContext2D, text: string, px: number) {
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  // Measured ten times the size: browsers round a small number's box to whole pixels.
  g.font = `700 ${px * 10}px ${family}`;
  const m = g.measureText(text);
  g.font = `700 ${px}px ${family}`;
  g.fillText(text, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 20, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 20);
}

/** The images behind the layer below: "spotmark:d:food:#7fdccb,#8fcdf5", "spotdot:d:food:#7fdccb" and "stopnum:3:d" (l on light maps). */
export function spotMarkIcon(id: string): ImageData | null {
  const stop = /^stopnum:(\d+):([dl])$/.exec(id);
  const m = stop ? null : /^spot(mark|dot):([dl]):([a-z]+):(.+)$/.exec(id);
  if (typeof document === "undefined") return null;
  if (stop) {
    const light = stop[2] === "l";
    return drawMark(true, light, [STOP_RING[light ? "l" : "d"]], (g) => centered(g, stop[1], stop[1].length > 1 ? 14.5 : 17));
  }
  if (!m) return null;
  const light = m[2] === "l";
  const glyph = MARK_GLYPH[m[3] as MarkKind];
  const colors = m[4].split(",").filter((c) => /^#[0-9a-f]{6}$/i.test(c)).map((c) => (light ? lightShade(c) : c));
  if (!glyph || !colors.length) return null;
  return drawMark(m[1] === "mark", light, colors, (g) => {
    g.scale(15 / 24, 15 / 24);
    g.translate(-12, -12);
    g.lineCap = g.lineJoin = "round";
    if (glyph.fill) {
      const p = new Path2D(glyph.fill);
      g.fill(p);
      g.lineWidth = 1;
      g.stroke(p);
    }
    if (glyph.d) {
      g.lineWidth = glyph.width ?? 2.2;
      g.stroke(new Path2D(glyph.d));
    }
  });
}

/** The glass button (or the small ring), with `inside` drawn from its center. */
function drawMark(big: boolean, light: boolean, colors: string[], inside: (g: CanvasRenderingContext2D) => void): ImageData | null {
  const size = big ? 42 : 20;
  const r = big ? R : 5.6;
  const c = document.createElement("canvas");
  c.width = c.height = size * MARK_RATIO;
  const g = c.getContext("2d");
  if (!g) return null;
  g.scale(MARK_RATIO, MARK_RATIO);
  g.translate(size / 2, size / 2);
  const disc = (fill: string | CanvasGradient) => {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };
  g.save();
  g.shadowColor = `rgba(0, 0, 0, ${light ? 0.35 : 0.6})`;
  g.shadowBlur = (big ? 5 : 2.5) * MARK_RATIO;
  g.shadowOffsetY = (big ? 2 : 1) * MARK_RATIO;
  disc(light ? "#fbfaf6" : "#1b2029");
  g.restore();
  if (big) {
    const shade = g.createLinearGradient(0, -r, 0, r);
    shade.addColorStop(0, light ? "#ffffff" : "#39414f");
    shade.addColorStop(1, light ? "#eceae2" : "#171b23");
    disc(shade);
  }
  // The ring: one arc per owner, with a small gap between them.
  const width = big ? 2.5 : 2.2;
  const gap = colors.length > 1 ? (big ? 0.16 : 0.3) : 0;
  g.lineWidth = width;
  g.lineCap = "round";
  colors.forEach((color, i) => {
    g.beginPath();
    g.arc(0, 0, r - width / 2 + 0.15, -Math.PI / 2 + (i * 2 * Math.PI) / colors.length + gap, -Math.PI / 2 + ((i + 1) * 2 * Math.PI) / colors.length - gap);
    g.strokeStyle = color;
    g.stroke();
  });
  if (big) {
    g.strokeStyle = g.fillStyle = light ? "#1d232b" : "#ffffff";
    inside(g);
  }
  return g.getImageData(0, 0, c.width, c.height);
}

/** Marks and names from here in, small rings further out (where a saved road's own line is
 *  enough). A whole number: the map only swaps images and text at whole zoom levels. */
const MARKS_FROM = 10;
const POINT = ["==", ["geometry-type"], "Point"];

function markImage(light: boolean): ExpressionSpecification {
  const t = light ? "l" : "d";
  const number = ["concat", ["get", "icon"], `:${t}`];
  return ["step", ["zoom"],
    ["case", ["has", "icon"], number, ["has", "road"], "", ["concat", `spotdot:${t}:`, ["get", "mark"]]],
    MARKS_FROM,
    ["case", ["has", "icon"], number, ["concat", `spotmark:${t}:`, ["get", "mark"]]],
  ] as unknown as ExpressionSpecification;
}

/** The places of a spot source (lib/spots.ts, spotFeatures), with their names. */
export function spotPointLayer(id: string, source: string): LayerSpecification {
  return {
    id, type: "symbol", source, filter: POINT as unknown as FilterSpecification,
    layout: {
      "icon-image": markImage(false), "icon-allow-overlap": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 6, 0.8, MARKS_FROM - 0.01, 1, MARKS_FROM, 0.86, 13, 1.08],
      "text-field": ["step", ["zoom"], "", MARKS_FROM, ["coalesce", ["get", "name"], ""]],
      "text-font": ["Noto Sans Bold"], "text-size": 12, "text-max-width": 9, "text-optional": true,
      "text-variable-anchor": ["top", "right", "left"], "text-radial-offset": 1.7, "text-justify": "auto",
    },
    paint: spotNamePaint(false),
  } as LayerSpecification;
}

const spotNamePaint = (light: boolean) => ({
  "text-color": light ? "#1d232b" : "#f4f6f8",
  "text-halo-color": light ? "rgba(255, 255, 255, 0.9)" : "rgba(10, 13, 18, 0.85)",
  "text-halo-width": 1.5,
});

/** The picked place's edge: a disc just wider than its mark, under it. */
export function spotFocusLayer(id: string, source: string, color: string): LayerSpecification {
  return {
    id, type: "circle", source, filter: ["==", ["get", "id"], ""],
    paint: {
      "circle-color": color,
      "circle-radius": ["interpolate", ["linear"], ["zoom"],
        MARKS_FROM - 0.01, ["case", ["has", "road"], 0, 8.5], MARKS_FROM, 0.86 * R + 2.8, 13, 1.08 * R + 3],
    },
  } as LayerSpecification;
}

/** The marks for a light or dark map. */
export function markPaint(light: boolean) {
  return { image: markImage(light), text: spotNamePaint(light) };
}
