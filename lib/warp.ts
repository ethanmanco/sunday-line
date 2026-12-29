/**
 * The loading picture (plan 109): strands of road light fly past and turn, like
 * looking down a spinning tunnel. It draws on a thread of its own, because the page is
 * busiest just then: building the map holds it up for 0.1 to 0.9 seconds at a time.
 *
 * Both functions are also sent as text (components/shell/MapSkeleton.tsx), so
 * each has to stand alone: no imports, nothing from outside its own braces.
 */

export type WarpMessage = { canvas?: OffscreenCanvas; still?: boolean; w?: number; h?: number; x?: number; dpr?: number; go?: boolean };

/** Runs in the worker: draws the strands, frame by frame. */
export function warpWorker() {
  const scope = self as unknown as { onmessage: (e: { data: WarpMessage }) => void; requestAnimationFrame?: (f: (now: number) => void) => number };
  // The scores' colors, as red, green and blue.
  const COLORS = [[251, 212, 76], [242, 125, 59], [212, 70, 106], [154, 50, 144], [245, 165, 36], [251, 212, 76]].map((c) => c.map((v) => v / 255));
  const COUNT = 240, LIFE = 3.8, GROW = 4, SPIN = 0.62, STEPS = 9, FADE = 0.45, NUMBERS = 9;
  // The same picture every time, evenly spread but with no pattern to see.
  let seed = 7;
  const any = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const strands = Array.from({ length: COUNT }, (_, i) => ({
    // One in each slice of the circle. Stepping by 91 keeps neighbors at different depths.
    turn: ((i + any()) / COUNT) * Math.PI * 2,
    from: 0.011 + any() * 0.017,
    age: ((((i * 91) % COUNT) + any() * 9) / COUNT) * LIFE,
    long: 0.22 + any() ** 2 * 0.55,
    wide: 0.005 + any() ** 2 * 0.016,
    bend: (any() - 0.5) * 0.3,
    color: COLORS[Math.floor(any() * COLORS.length)],
  }));
  let canvas: OffscreenCanvas | null = null, gl: WebGLRenderingContext | null = null;
  let w = 0, h = 0, x = 0, dpr = 1, still = false, going = true, running = false, last = 0, time = 0;
  // Two points across for each step along, two more for each round end, and one doubled at each end to jump to the next strand.
  const data = new Float32Array(COUNT * (STEPS + 5) * 2 * NUMBERS);

  /** On the graphics card: a plain canvas took 19 ms a frame in Firefox at 1440p. */
  const start = () => {
    gl = canvas!.getContext("webgl", { antialias: false, depth: false }) as WebGLRenderingContext | null;
    if (!gl) return;
    const program = gl.createProgram();
    const add = (type: number, text: string) => { const s = gl!.createShader(type)!; gl!.shaderSource(s, text); gl!.compileShader(s); gl!.attachShader(program, s); };
    add(gl.VERTEX_SHADER, "attribute vec2 p;attribute vec3 e;attribute vec4 c;uniform vec2 s;varying vec3 d;varying vec4 k;void main(){d=e;k=c;gl_Position=vec4(p.x/s.x*2.-1.,1.-p.y/s.y*2.,0,1);}");
    // How far this dot is from the strand's edge, so edges and ends are smooth and round.
    add(gl.FRAGMENT_SHADER, "precision mediump float;varying vec3 d;varying vec4 k;void main(){float a=k.a*clamp(d.z-length(vec2(d.x,max(d.y,0.)))+.5,0.,1.);gl_FragColor=vec4(k.rgb*a,a);}");
    ["p", "e", "c"].forEach((name, i) => gl!.bindAttribLocation(program, i, name));
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    [[2, 0], [3, 2], [4, 5]].forEach(([size, from], i) => { gl!.enableVertexAttribArray(i); gl!.vertexAttribPointer(i, size, gl!.FLOAT, false, NUMBERS * 4, from * 4); });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    screen = gl.getUniformLocation(program, "s");
  };
  let screen: WebGLUniformLocation | null = null;

  const draw = () => {
    if (!canvas || !gl || !w || !h) return;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const size = Math.max(W, H), mx = x * dpr, my = H / 2, reach = Math.hypot(Math.max(mx, W - mx), my);
    const shown = still ? 0.35 : Math.min(1, time / FADE);
    let n = 0;
    for (const s of strands) {
      const at = ((s.age + time) % LIFE) / LIFE;
      if (size * s.from * Math.exp(GROW * (at - s.long / LIFE)) > reach) continue;
      const light = shown * (at < 0.3 ? at / 0.3 * 0.5 : at < 0.6 ? 0.5 + (at - 0.3) / 0.3 * 0.4 : at < 0.82 ? 0.9 : (1 - at) / 0.18 * 0.9);
      const [red, green, blue] = s.color;
      const point = (px: number, py: number, side: number, over: number, half: number) => {
        data[n++] = px; data[n++] = py; data[n++] = side; data[n++] = over; data[n++] = half;
        data[n++] = red; data[n++] = green; data[n++] = blue; data[n++] = light;
      };
      const across = (px: number, py: number, dx: number, dy: number, over: number, half: number) => {
        const out = half + 1;
        point(px - dy * out, py + dx * out, out, over, half);
        point(px + dy * out, py - dx * out, -out, over, half);
      };
      // Where the strand was a moment ago is where its tail is: out from the middle, and round.
      let bx = 0, by = 0, bh = 0;
      for (let k = 0; k <= STEPS; k++) {
        const back = s.long * (1 - k / STEPS), r = size * s.from * Math.exp(GROW * (at - back / LIFE));
        const a = s.turn + SPIN * (time - back) + s.bend * s.long * Math.sin((k / STEPS) * Math.PI);
        const px = mx + Math.cos(a) * r, py = my + Math.sin(a) * r;
        const half = Math.min(size * 0.0042, r * s.wide) * (0.35 + 0.65 * (k / STEPS)) + 0.35 * dpr;
        if (k) {
          const far = Math.hypot(px - bx, py - by) || 1, dx = (px - bx) / far, dy = (py - by) / far;
          if (k === 1) {
            const out = bh + 1, from = n;
            across(bx - dx * out, by - dy * out, dx, dy, out, bh);
            // The strip jumps here from the last strand: its first point, twice.
            data.copyWithin(from + NUMBERS, from, from + NUMBERS * 2);
            n += NUMBERS;
            across(bx, by, dx, dy, 0, bh);
          }
          across(px, py, dx, dy, 0, half);
          if (k === STEPS) {
            across(px + dx * (half + 1), py + dy * (half + 1), dx, dy, half + 1, half);
            data.copyWithin(n, n - NUMBERS, n);
            n += NUMBERS;
          }
        }
        bx = px; by = py; bh = half;
      }
    }
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(screen, W, H);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, n / NUMBERS);
  };
  const next = (f: (now: number) => void) => (scope.requestAnimationFrame ? scope.requestAnimationFrame(f) : setTimeout(() => f(performance.now()), 16));
  const frame = (now: number) => {
    if (!going || still) { running = false; return; }
    // A late frame moves on by a small step, not a jump.
    if (last) time += Math.min(now - last, 40) / 1000;
    last = now;
    draw();
    next(frame);
  };
  scope.onmessage = ({ data: say }) => {
    if (say.canvas) { canvas = say.canvas; still = !!say.still; start(); }
    if (say.w) { w = say.w; h = say.h ?? h; x = say.x ?? w / 2; dpr = say.dpr ?? 1; }
    if (say.go !== undefined) going = say.go;
    // Out of sight: give the picture's memory back.
    if (!going) { time = 0; if (canvas) canvas.width = canvas.height = 1; return; }
    if (still) draw();
    else if (!running) { running = true; last = 0; next(frame); }
    else draw();
  };
}

/** Puts the picture in `box` and starts it. Does nothing the second time, or in a browser that can't draw off the page's thread. */
export function startWarp(box: HTMLElement, code: string) {
  if (box.querySelector("canvas") || !window.Worker || !HTMLCanvasElement.prototype.transferControlToOffscreen) return;
  try {
    const worker = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
    const canvas = document.createElement("canvas");
    box.appendChild(canvas);
    const off = canvas.transferControlToOffscreen();
    // The middle of the map you can see, beside the list (globals.css --mid).
    const size = () => ({ w: box.clientWidth, h: box.clientHeight, x: parseFloat(getComputedStyle(box).transformOrigin), dpr: Math.min(window.devicePixelRatio || 1, 2) });
    worker.postMessage({ canvas: off, still: matchMedia("(prefers-reduced-motion: reduce)").matches, ...size() }, [off]);
    new ResizeObserver(() => { if (box.clientWidth) worker.postMessage(size()); }).observe(box);
    // Draw only while it can be seen: the stylesheet hides it once the map has faded in, and may bring it back.
    const seen = (e: Event) => { if (e.target === box) worker.postMessage({ go: getComputedStyle(box).visibility === "visible" }); };
    box.addEventListener("transitionrun", seen);
    box.addEventListener("transitionend", seen);
  } catch {
    // The plain ground color is fine too.
  }
}
