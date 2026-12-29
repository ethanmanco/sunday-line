import { roadHeading } from "./nicknames";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { decodePolyline } from "./polyline";
import { lengthText, scoreColor, scoreInk, speedShort, STATUS_LABEL } from "./roads";
import { townOnly, tripLine, type TripPreview } from "./tripPreview";
import type { Road } from "./types";

export const OG_SIZE = { width: 1200, height: 630 };

export async function ogFonts() {
  const dir = path.join(process.cwd(), "assets", "fonts");
  const [display, body] = await Promise.all([
    readFile(path.join(dir, "BarlowCondensed-Bold.ttf")),
    readFile(path.join(dir, "Barlow-Medium.ttf")),
  ]);
  return [
    { name: "Display", data: display, weight: 700 as const, style: "normal" as const },
    { name: "Body", data: body, weight: 500 as const, style: "normal" as const },
  ];
}

/** Fit a road's line into a box, keeping its shape (equirectangular, scaled by latitude). */
function linePath(coords: [number, number][], w: number, h: number, pad: number): string {
  const lat0 = coords.reduce((a, c) => a + c[1], 0) / coords.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xs = coords.map((c) => c[0] * k);
  const ys = coords.map((c) => -c[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((w - 2 * pad) / Math.max(maxX - minX, 1e-9), (h - 2 * pad) / Math.max(maxY - minY, 1e-9));
  const ox = (w - (maxX - minX) * s) / 2;
  const oy = (h - (maxY - minY) * s) / 2;
  return xs.map((x, i) => `${i ? "L" : "M"}${(ox + (x - minX) * s).toFixed(1)} ${(oy + (ys[i] - minY) * s).toFixed(1)}`).join(" ");
}

const BG = "#101318";
const PANEL = "#171b22";
const LINE = "#272d37";
const TEXT = "#e8ebef";
const DIM = "#9aa3ae";

function Brand() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <div style={{ display: "flex", width: 40, height: 22, background: "linear-gradient(90deg, #9a3290, #f27d3b 55%, #fbd44c)", borderRadius: 3 }} />
      <div style={{ fontFamily: "Display", fontSize: 34, letterSpacing: 5, color: TEXT }}>SUNDAY LINE</div>
    </div>
  );
}

export function RoadCard({ road: r }: { road: Road }) {
  const head = roadHeading(r);
  const coords = decodePolyline(r.line);
  const d = linePath(coords, 470, 470, 40);
  const color = scoreColor(r.scores.overall);
  const stats: [string, number][] = [
    ["Twisty", r.scores.twisty],
    ["Speed", r.scores.speed],
    ...(r.scores.pavement_known === 0 ? [] : [["Pavement", r.scores.pavement] as [string, number]]),
  ];
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", background: BG, color: TEXT, fontFamily: "Body", padding: 56, gap: 48 }}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between" }}>
        <Brand />
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
            <div style={{ display: "flex", flexShrink: 0, alignItems: "center", justifyContent: "center", width: 104, height: 104, borderRadius: 22, background: color, color: scoreInk(r.scores.overall), fontFamily: "Display", fontSize: 64 }}>
              {String(r.scores.overall)}
            </div>
            {/* A long name wraps onto two lines; the score keeps its full size beside it. */}
            <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", fontFamily: "Display", fontSize: head.title.length > 40 ? 42 : head.title.length > 20 ? 50 : 62, lineHeight: 1.02 }}>{head.title}</div>
              <div style={{ display: "flex", fontSize: 26, color: DIM, marginTop: 6 }}>
                {[head.also, [r.near && `Near ${r.near}`, r.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 14 }}>
            {stats.map(([k, v]) => (
              <div key={k} style={{ display: "flex", flexDirection: "column", background: PANEL, border: `1px solid ${LINE}`, borderRadius: 14, padding: "12px 20px", minWidth: 150 }}>
                <div style={{ display: "flex", fontSize: 20, color: DIM }}>{k}</div>
                <div style={{ display: "flex", fontFamily: "Display", fontSize: 44, color: scoreColor(v) }}>{String(v ?? "")}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", fontSize: 26, color: TEXT }}>
            {`${lengthText(r, "imperial")} · ${speedShort(r)} · ${STATUS_LABEL[r.status]}`}
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 18, color: DIM }}>Road data © OpenStreetMap contributors</div>
      </div>
      <div style={{ display: "flex", width: 470, height: 518, background: PANEL, border: `1px solid ${LINE}`, borderRadius: 24, alignItems: "center", justifyContent: "center" }}>
        <svg width="470" height="470" viewBox="0 0 470 470">
          <path d={d} fill="none" stroke="#08090b" strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
          <path d={d} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
}

const TRIP_MAP = { w: 560, h: 516, pad: 62 };
/** Squares a trip card's map may load for its background; a longer trip goes without. */
const MOST_SQUARES = 8;

/** Where a trip card's map is: turns a place into its spot on the picture, and lists the squares in view. */
function tripMap(trip: TripPreview) {
  const { w, h, pad } = TRIP_MAP;
  const all = [trip.from.point, trip.to.point, ...trip.roads.flatMap((r) => decodePolyline(r.line))];
  const k = Math.cos((((trip.from.point[1] + trip.to.point[1]) / 2) * Math.PI) / 180);
  const xs = all.map((p) => p[0] * k), ys = all.map((p) => p[1]);
  const midX = (Math.min(...xs) + Math.max(...xs)) / 2, midY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const s = Math.min((w - 2 * pad) / Math.max(Math.max(...xs) - Math.min(...xs), 0.02), (h - 2 * pad) / Math.max(Math.max(...ys) - Math.min(...ys), 0.02));
  const put = ([x, y]: [number, number]): [number, number] => [w / 2 + (x * k - midX) * s, h / 2 - (y - midY) * s];
  const squares: string[] = [];
  for (let y = Math.floor(midY - h / 2 / s); y <= midY + h / 2 / s; y++) {
    for (let x = Math.floor((midX - w / 2 / s) / k); x <= (midX + w / 2 / s) / k; x++) squares.push(`${y}_${x}`);
  }
  return { put, squares: squares.length > MOST_SQUARES ? [] : squares };
}
export const tripSquares = (trip: TripPreview) => tripMap(trip).squares;

/** A shared trip's card (plan 163): the two towns, and the roads between them drawn where they are, over the other roads around. */
export function TripCard({ trip, around }: { trip: TripPreview; around: Road[] }) {
  const { w: W, h: H } = TRIP_MAP;
  const { put } = tripMap(trip);
  const d = (line: [number, number][]) => line.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
  const ends = [put(trip.from.point), put(trip.to.point)];
  const off = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // Each road the way it's driven: its nearer end first.
  let at = ends[0];
  const lines = trip.roads.map((r) => {
    const line = decodePolyline(r.line).map(put);
    if (off(line[line.length - 1], at) < off(line[0], at)) line.reverse();
    at = line[line.length - 1];
    return { line, color: scoreColor(r.scores.overall) };
  });
  // The way between the roads isn't known here, so it's only hinted at.
  const between = [ends[0], ...lines.flatMap((l) => [l.line[0], l.line[l.line.length - 1]]), ends[1]];
  const gaps = between.flatMap((p, i) => (i % 2 ? [] : [d([p, between[i + 1]])])).join(" ");
  // Faint and small: a point every couple of pixels is plenty.
  const back = around.map((r) => {
    let last: [number, number] | null = null;
    const line = decodePolyline(r.line).map(put);
    return d(line.filter((p, i) => {
      if (last && i < line.length - 1 && off(p, last) < 2) return false;
      last = p;
      return true;
    }));
  }).join(" ");
  const names = [townOnly(trip.from), townOnly(trip.to)];
  const big = Math.max(...names.map((n) => n.length + 3)) > 17 ? 52 : 68;
  const line = tripLine(trip);
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", background: BG, color: TEXT, fontFamily: "Body", padding: 56, gap: 40 }}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, justifyContent: "space-between" }}>
        <Brand />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontFamily: "Display", fontSize: big, lineHeight: 1.02 }}>{names[0]}</div>
          <div style={{ display: "flex", fontFamily: "Display", fontSize: big, lineHeight: 1.02 }}>{`to ${names[1]}`}</div>
          <div style={{ display: "flex", fontSize: 30, color: line ? "#fbb040" : DIM, marginTop: 14 }}>{line ?? "The good backroads along the way"}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 22 }}>
            {trip.roads.map((r) => {
              const { title } = roadHeading(r);
              return (
                <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ display: "flex", flexShrink: 0, alignItems: "center", justifyContent: "center", width: 44, height: 40, borderRadius: 9, background: scoreColor(r.scores.overall), color: scoreInk(r.scores.overall), fontFamily: "Display", fontSize: 27 }}>
                    {String(r.scores.overall)}
                  </div>
                  <div style={{ display: "flex", fontSize: 26 }}>{title.length > 32 ? title.slice(0, 31).trimEnd() + "…" : title}</div>
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 18, color: DIM }}>Road data © OpenStreetMap contributors</div>
      </div>
      <div style={{ display: "flex", position: "relative", width: W + 2, height: H + 2, background: PANEL, border: `1px solid ${LINE}`, borderRadius: 24, overflow: "hidden" }}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          {back && <path d={back} fill="none" stroke="#333b47" strokeWidth="1.6" strokeLinejoin="round" />}
          <path d={gaps} fill="none" stroke="#a3adb9" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 10" />
          {lines.map((l, i) => <path key={i} d={d(l.line)} fill="none" stroke="#08090b" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />)}
          {lines.map((l, i) => <path key={i} d={d(l.line)} fill="none" stroke={l.color} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />)}
          {ends.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="9" fill={TEXT} stroke="#08090b" strokeWidth="4" />)}
        </svg>
        {ends.map((p, i) => {
          const [x, y] = p;
          const wide = 330;
          // Outside the drawing: above the higher town, below the lower one.
          const above = p[1] < ends[1 - i][1] || (p[1] === ends[1 - i][1] && i === 0);
          return (
            <div key={i} style={{ position: "absolute", display: "flex", width: wide, left: Math.min(W - wide - 14, Math.max(14, x - wide / 2)), top: above ? y - 48 : y + 14,
              justifyContent: x < wide / 2 + 14 ? "flex-start" : x > W - wide / 2 - 14 ? "flex-end" : "center", fontSize: 25, color: TEXT }}>
              <div style={{ display: "flex", whiteSpace: "nowrap", background: "rgba(23,27,34,0.82)", borderRadius: 8, padding: "1px 8px" }}>{names[i]}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A state page's card: the state, and its best three roads with their Overall scores. */
/** A state's share card, or a city's with `within` (miles). */
export function StateCard({ name, drivers, roads, within }: { name: string; drivers: number; roads: Pick<Road, "id" | "name" | "near" | "scores">[]; within?: number }) {
  const top = roads.slice(0, 3);
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: BG, color: TEXT, fontFamily: "Body", padding: 56 }}>
      <Brand />
      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 30, color: DIM }}>{`Best driving and motorcycle roads ${within ? "near" : "in"}`}</div>
          <div style={{ display: "flex", fontFamily: "Display", fontSize: name.length > 14 ? 84 : 100, lineHeight: 1 }}>{name}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {top.map((r, i) => (
            <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <div style={{ display: "flex", flexShrink: 0, alignItems: "center", justifyContent: "center", width: 56, height: 56, borderRadius: 12, background: scoreColor(r.scores.overall), color: scoreInk(r.scores.overall), fontFamily: "Display", fontSize: 32 }}>
                {String(r.scores.overall)}
              </div>
              <div style={{ display: "flex", fontSize: 30 }}>{`${i + 1}. ${r.name.length > 44 ? r.name.slice(0, 43) + "…" : r.name}`}</div>
              {r.near && <div style={{ display: "flex", fontSize: 24, color: DIM }}>{`near ${r.near}`}</div>}
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
        <div style={{ display: "flex", fontSize: 24, color: DIM }}>{`Top ${roads.length} of ${drivers.toLocaleString("en-US")} driver's roads${within ? ` within ${within} miles` : ""}, rated at legal speeds`}</div>
        <div style={{ display: "flex", fontSize: 18, color: DIM }}>Road data © OpenStreetMap contributors</div>
      </div>
    </div>
  );
}

export function SiteCard({ count }: { count: number }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: BG, color: TEXT, fontFamily: "Body", padding: 64 }}>
      <Brand />
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ fontFamily: "Display", fontSize: 84, lineHeight: 1 }}>Great roads to drive and ride</div>
        <div style={{ fontSize: 32, color: DIM }}>
          {`${count.toLocaleString("en-US")} roads across the United States, rated against real race tracks at legal speeds.`}
        </div>
      </div>
      <div style={{ display: "flex", height: 12, borderRadius: 6, background: "linear-gradient(90deg, #4b2c86, #9a3290, #d4466a, #f27d3b, #fbd44c)" }} />
    </div>
  );
}
