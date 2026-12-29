"use client";

/** The drawing part of the stats chart: one big plot drawn to size, and the tiny ones (plan 111). */
import { useEffect, useRef, useState } from "react";
import { axisTicks, bucketTitle, isWeekend, niceAxis } from "@/lib/statsAxis";
import { compact, fmt, type Bucket, type Group } from "./shared";

export type Style = "bars" | "line";
export type Values = (number | null)[];

/** A bar with a rounded top, from the baseline up. */
function barPath(x: number, w: number, top: number, base: number) {
  const r = Math.min(4, w / 2, base - top);
  return `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${base} Z`;
}

/** A line through the known values, broken where there's no data. `base`: close each run down to it, for the fill. */
function linePath(vals: Values, cx: (i: number) => number, y: (v: number) => number, base?: number) {
  let d = "";
  let start = -1;
  const close = (end: number) => {
    if (base !== undefined && start >= 0) d += `L${cx(end).toFixed(1)},${base} L${cx(start).toFixed(1)},${base} Z `;
    start = -1;
  };
  vals.forEach((v, i) => {
    if (v === null) return close(i - 1);
    d += `${start < 0 ? "M" : "L"}${cx(i).toFixed(1)},${y(v).toFixed(1)} `;
    if (start < 0) start = i;
  });
  close(vals.length - 1);
  return d;
}

/** The small charts under "Show every chart at once". */
export function MiniPlot({ values, style }: { values: Values; style: Style }) {
  const W = 320;
  const H = 48;
  const top = Math.max(1, ...values.map((v) => v ?? 0));
  const slot = W / Math.max(1, values.length);
  const gap = Math.min(2, slot * 0.25);
  const cx = (i: number) => i * slot + slot / 2;
  const y = (v: number) => H - (v / top) * (H - 4);
  return (
    <svg viewBox={`0 0 ${W} ${H + 2}`} className="stats-svg small" aria-hidden="true">
      <line x1="0" x2={W} y1={H + 0.5} y2={H + 0.5} className="stats-axis" />
      {style === "line" ? <path d={linePath(values, cx, y)} className="stats-line" /> : values.map((v, i) =>
        v ? <path key={i} className="stats-bar" d={barPath(i * slot + gap / 2, Math.max(1, slot - gap), Math.min(H - 2, y(v)), H)} /> : null)}
    </svg>
  );
}

export interface Detail { key: string; label: string; value: number; main?: boolean }

/**
 * The big chart. It draws at its real size in pixels, so text and lines stay
 * the same size on a phone and a wide screen, and a wide screen gets more of
 * them. Pointing at (or tapping, or arrowing to) a bucket opens its numbers.
 */
export function Plot({ values, previous, buckets, group, style, average, current, label, details }: {
  values: Values;
  previous: Values | null;
  buckets: Bucket[];
  group: Group;
  style: Style;
  average: number | null;
  /** The bucket still filling up (today, this hour), or -1. */
  current: number;
  label: string;
  details: (i: number) => Detail[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const see = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    see.observe(el);
    return () => see.disconnect();
  }, []);

  const n = values.length;
  const { w: W, h: full } = size;
  const known = [...values, ...(previous ?? []).slice(0, n)].filter((v): v is number => v !== null);
  const ticks = niceAxis(Math.max(0, ...known), full > 280 ? 6 : 4);
  const top = ticks[ticks.length - 1];
  const left = 12 + compact.format(top).length * 7;
  const H = full - 24;
  const slot = (W - left - 2) / Math.max(1, n);
  const barW = Math.min(72, Math.max(1, slot - Math.min(slot * 0.25, slot > 24 ? 8 : 2)));
  const y = (v: number) => H - (v / top) * (H - 20);
  const cx = (i: number) => left + i * slot + slot / 2;
  const i = picked !== null && picked < n ? picked : null;
  const highest = Math.max(0, ...values.map((v) => v ?? 0));
  // A number on every mark once each has room for one, and nothing else runs through them.
  const numbers = !previous && average === null && slot >= 12 + compact.format(highest).length * 7;

  // On a line, the number goes under a dip, so the line doesn't run through it.
  const dip = (k: number) => style === "line" && k > 0 && k < n - 1 && values[k]! < (values[k - 1] ?? 0) && values[k]! < (values[k + 1] ?? 0) && y(values[k]!) < H - 22;

  const at = (e: React.PointerEvent) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left - left;
    return Math.min(n - 1, Math.max(0, Math.floor(x / slot)));
  };
  const step = (e: React.KeyboardEvent) => {
    const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (e.key === "Escape") setPicked(null);
    if (!by || !n) return;
    e.preventDefault();
    setPicked(i === null ? n - 1 : Math.min(n - 1, Math.max(0, i + by)));
  };

  return (
    <div ref={box} className="stats-plot" role="group" tabIndex={0} onKeyDown={step} onBlur={() => setPicked(null)}
      aria-label={`${label} per ${group}, ${n} in all, highest ${fmt(highest)}. Left and right arrows read each one.`}>
      {W > 0 && (
        <svg width={W} height={full} className="stats-svg" aria-hidden="true"
          onPointerMove={(e) => { if (e.pointerType === "mouse") setPicked(at(e)); }}
          onPointerLeave={(e) => { if (e.pointerType === "mouse") setPicked(null); }}
          onPointerUp={(e) => { const k = at(e); if (e.pointerType !== "mouse") setPicked(k === i ? null : k); }}>
          <rect width={W} height={full} fill="transparent" />
          {group === "day" && n > 7 && n <= 120 && buckets.map((b, k) => isWeekend(b.day) && (
            <rect key={b.day} x={left + k * slot} y={y(top)} width={slot} height={H - y(top)} className="stats-weekend" />
          ))}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={W} y1={Math.round(y(t)) + 0.5} y2={Math.round(y(t)) + 0.5} className={t === 0 ? "stats-axis" : "stats-grid"} />
              <text x={left - 7} y={y(t) + 4} className="stats-tick" textAnchor="end">{compact.format(t)}</text>
            </g>
          ))}
          {axisTicks(buckets.map((b) => b.day), group, slot).map((t) => {
            const x = cx(t.i);
            const half = t.label.length * 3.2;
            const anchor = x + half > W ? "end" : x - half < 0 ? "start" : "middle";
            return (
              <text key={t.i} x={anchor === "end" ? W : anchor === "start" ? 0 : x} y={H + 18} textAnchor={anchor}
                className={`stats-tick${t.i === current ? " now" : ""}`}>{t.label}</text>
            );
          })}
          {i !== null && <rect x={left + i * slot} y={y(top)} width={slot} height={H - y(top)} className="stats-column" />}

          {style === "bars" && values.map((v, k) => (v ? (
            <path key={k} className={`stats-bar${k === i ? " on" : ""}${k === current ? " partial" : ""}`}
              d={barPath(cx(k) - barW / 2, barW, Math.min(H - 2, y(v)), H)} />
          ) : null))}
          {style === "line" && (
            <>
              <path d={linePath(values, cx, y, H)} className="stats-area" />
              <path d={linePath(values, cx, y)} className="stats-line" />
              {values.map((v, k) => (v !== null && (slot >= 14 || k === i || n === 1) ? (
                <circle key={k} cx={cx(k)} cy={y(v)} r={k === i ? 5 : 3} className="stats-dot" />
              ) : null))}
            </>
          )}
          {previous && <path d={linePath(previous.slice(0, n), cx, y)} className="stats-line before" />}
          {average !== null && <line x1={left} x2={W} y1={y(average)} y2={y(average)} className="stats-avg" />}
          {numbers && values.map((v, k) => (v ? (
            <text key={k} x={cx(k)} y={dip(k) ? y(v) + 18 : y(v) - (style === "line" ? 9 : 5)} textAnchor="middle" className="stats-number">{compact.format(v)}</text>
          ) : null))}
        </svg>
      )}
      <div className="stats-tip" role="status" hidden={i === null}
        style={i === null ? undefined : cx(i) > W / 2 ? { right: W - cx(i) + slot / 2 + 8 } : { left: cx(i) + slot / 2 + 8 }}>
        {i !== null && (
          <>
            <p>{bucketTitle(buckets[i].day, group)}{i === current ? ", so far" : ""}</p>
            {values[i] === null ? <span>{buckets[i].future ? "Not yet" : "No data"}</span> : (
              <dl>
                {details(i).map((d) => (
                  <div key={d.key} className={d.main ? "main" : undefined}><dt>{d.label}</dt><dd>{fmt(d.value)}</dd></div>
                ))}
              </dl>
            )}
          </>
        )}
      </div>
    </div>
  );
}
