/**
 * The drive egg's car (plan 70): the whole drive worked out ahead, as a list
 * of frames. Measured in screen pixels at the zoom the road is shown at, since
 * the car is drawn far bigger than life: a real hairpin is smaller than the
 * car, so its slides follow the corners you can see on the map instead.
 */

type LL = [number, number];
type XY = [number, number];

/** One moment of the drive. Angles in degrees, clockwise from north. */
export type Frame = {
  /** The middle of the car. */
  at: LL;
  /** Which way the car points. */
  facing: number;
  /** How far it points away from the way it's going: positive with the nose to the right. */
  drift: number;
  /** The rear tires, left and right. */
  tires: [LL, LL];
  /** 0 with the tires gripping, up to 1 in a full slide. */
  slide: number;
  /** How much of the road is behind it, 0 to 1. */
  done: number;
};

export type Drive = { frames: Frame[]; /** The road, evenly spaced, for the trail. */ line: LL[] };

/** Frames a second. */
export const FPS = 60;
/** The most the car hangs its tail out in a corner. */
export const MAX_DRIFT = 68;

const K = Math.PI / 180;
/** Pixels between the points the road is measured at. */
const DS = 2;
/** From the car's middle to its front and rear wheels, and out to each side. */
const AXLE = 10;
const SIDE = 8;
/** The handbrake stop at the end of the road: how long it is, and how far around the car comes. */
const STOP = 80;
const STOP_TURN = 100;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function project([lng, lat]: LL, size: number): XY {
  const s = Math.sin(lat * K);
  return [((lng + 180) / 360) * size, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size];
}

function unproject([x, y]: XY, size: number): LL {
  return [(x / size) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) / K];
}

/** The line with a point every DS pixels or so, both ends kept. */
function even(pts: XY[]): { pts: XY[]; length: number } {
  const run = [0];
  for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const length = run[run.length - 1];
  const n = Math.max(2, Math.round(length / DS));
  const out: XY[] = [];
  let i = 1;
  for (let k = 0; k <= n; k++) {
    const d = (length * k) / n;
    while (i < pts.length - 1 && run[i] < d) i++;
    const span = run[i] - run[i - 1];
    const f = span > 0 ? (d - run[i - 1]) / span : 0;
    out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]);
  }
  return { pts: out, length };
}

/** The line a car this size would take: small kinks rounded off, both ends kept. */
function rounded(pts: XY[], sigma: number): XY[] {
  const reach = Math.ceil((sigma * 2.5) / DS);
  const last = pts.length - 1;
  const get = (i: number): XY => {
    if (i < 0) return [2 * pts[0][0] - pts[Math.min(last, -i)][0], 2 * pts[0][1] - pts[Math.min(last, -i)][1]];
    if (i > last) return [2 * pts[last][0] - pts[Math.max(0, 2 * last - i)][0], 2 * pts[last][1] - pts[Math.max(0, 2 * last - i)][1]];
    return pts[i];
  };
  return pts.map((_, i) => {
    let x = 0;
    let y = 0;
    let sum = 0;
    for (let j = -reach; j <= reach; j++) {
      const w = Math.exp(-((j * DS) ** 2) / (2 * sigma * sigma));
      const p = get(i + j);
      x += p[0] * w;
      y += p[1] * w;
      sum += w;
    }
    return [x / sum, y / sum];
  });
}

/** Works out the drive along `coords`, shown at map zoom `zoom`. */
export function planDrive(coords: LL[], zoom: number): Drive {
  const size = 512 * 2 ** zoom;
  const road = even(coords.map((c) => project(c, size)));
  const path = rounded(road.pts, 8);
  const last = path.length - 1;
  const line = road.pts.map((p) => unproject(p, size));

  // Which way the road goes at each point, without jumps from 359 to 0.
  const raw: number[] = [];
  for (let i = 0; i <= last; i++) {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(last, i + 1)];
    const h = Math.atan2(b[0] - a[0], a[1] - b[1]) / K;
    raw.push(i ? raw[i - 1] + ((((h - raw[i - 1]) % 360) + 540) % 360) - 180 : h);
  }
  // Evened out over about half a car, so switchbacks smaller than the car don't make it twitch.
  const way = rounded(raw.map((h): XY => [h, 0]), 9).map((p) => p[0]);
  const turn = (i: number, back: number, ahead: number) =>
    way[clamp(Math.round(i + ahead / DS), 0, last)] - way[clamp(Math.round(i - back / DS), 0, last)];

  // Quick on the straights, off the gas for corners, hard on the brakes at the end.
  const stopFrom = last - Math.min(STOP, road.length * 0.4) / DS;
  const pace = path.map((_, i) => {
    const corner = 1 / (1 + Math.abs(turn(i, 12, 20)) / 110);
    const brake = i > stopFrom ? Math.sqrt((last - i) / (last - stopFrom)) : 1;
    const launch = Math.min(1, 0.35 + i / 25);
    return Math.max(0.2, corner * brake * launch);
  });
  const reach = [0]; // when it gets to each point
  for (let i = 1; i <= last; i++) reach.push(reach[i - 1] + 1 / pace[i]);
  // About 270 pixels a second, whatever the road: from 2.2 to 4.5 seconds.
  const seconds = clamp(road.length / 270, 2.2, 4.5);
  const scale = seconds / reach[last];

  // The tail swings like a weight on a spring: out before the corner, held
  // through it, and a little past straight on the way back.
  const frames: Frame[] = [];
  const steps = Math.ceil((seconds + 0.6) * FPS);
  const SUB = 4;
  const dt = 1 / FPS / SUB;
  const PULL = 13;
  const GIVE = 0.55;
  let drift = 0;
  let swing = 0;
  let i = 0;
  // The way it last slid: the stop at the end comes around the same way.
  let side = 1;
  for (let f = 0; f <= steps; f++) {
    const t = f / FPS / scale;
    while (i < last && reach[i + 1] <= t) i++;
    const part = i < last ? clamp((t - reach[i]) / (reach[i + 1] - reach[i]), 0, 1) : 0;
    let want: number;
    if (i >= stopFrom) want = side * STOP_TURN;
    else {
      const corner = turn(i, 18, 42);
      want = Math.sign(corner) * clamp((Math.abs(corner) - 7) * 1.7, 0, MAX_DRIFT);
      if (Math.abs(want) > 15) side = Math.sign(want);
    }
    if (f) {
      for (let s = 0; s < SUB; s++) {
        swing += ((want - drift) * PULL * PULL - 2 * GIVE * PULL * swing) * dt;
        drift += swing * dt;
      }
    }
    const b = path[Math.min(last, i + 1)];
    const nose: XY = [path[i][0] + (b[0] - path[i][0]) * part, path[i][1] + (b[1] - path[i][1]) * part];
    const facing = way[i] + (way[Math.min(last, i + 1)] - way[i]) * part + drift;
    // The front wheels stay near the road and the tail swings wide.
    const grip = Math.min(1, Math.abs(drift) / 30);
    const ux = Math.sin(facing * K);
    const uy = -Math.cos(facing * K);
    const wx = Math.sin((facing - drift) * K);
    const wy = -Math.cos((facing - drift) * K);
    const mid: XY = [nose[0] + (wx - ux) * AXLE * grip, nose[1] + (wy - uy) * AXLE * grip];
    const tire = (o: number): LL => unproject([mid[0] - ux * AXLE - uy * o, mid[1] - uy * AXLE + ux * o], size);
    const moving = i < last ? Math.min(1, pace[i] * 1.8) : 0;
    frames.push({
      at: unproject(mid, size),
      facing,
      drift,
      tires: [tire(-SIDE), tire(SIDE)],
      slide: clamp((Math.abs(drift) - 14) / 30, 0, 1) * moving,
      done: clamp((i + part) / last, 0, 1),
    });
  }
  return { frames, line };
}
