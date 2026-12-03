"use client";

/** The admin stats chart: one or every metric, as bars or a line, against the period before (13.20). */
import { useMemo, useState } from "react";
import { bucketLabel, HOUR_MAX_DAYS, hourLabel, shortDay } from "@/lib/statsDates";
import { compact, fmt, METRICS, type Bucket, type Group, type Metric, type Stats, type Visitors } from "./shared";

type Style = "bars" | "line";
type Show = "each" | "total";

/** One value per bucket; unique visitors are matched to our buckets by date (null before Vercel's data starts). */
function valuesFor(metric: Metric, buckets: Bucket[], visitors: Visitors | null): (number | null)[] {
  if (metric !== "uniques") return buckets.map((b) => (b.future ? null : b[metric] ?? 0));
  const since = visitors?.since ?? "";
  const out: (number | null)[] = buckets.map((_, k) => {
    const next = buckets[k + 1]?.day;
    return next !== undefined && next <= since ? null : 0;
  });
  for (const r of visitors?.series ?? []) {
    let i = -1;
    for (let k = 0; k < buckets.length; k++) if (buckets[k].day <= r.day) i = k;
    if (i >= 0) out[i] = Math.max(out[i] ?? 0, r.visitors);
  }
  return out;
}

export function ChartCard({ stats, visitors, group, onGroup }: {
  stats: Stats;
  visitors: Visitors | null;
  group: Group;
  onGroup: (g: Group) => void;
}) {
  const [metric, setMetric] = useState<Metric>("visits");
  const [style, setStyle] = useState<Style>("bars");
  const [show, setShow] = useState<Show>("each");
  const [compare, setCompare] = useState(false);
  const [average, setAverage] = useState(false);
  const [all, setAll] = useState(false);

  // Vercel's unique visitors come by the day, so they sit out the hourly chart.
  const metrics = METRICS.filter((m) => m.key !== "uniques" || (visitors && stats.group !== "hour"));
  const m = metrics.find((x) => x.key === metric) ?? metrics.find((x) => x.key === "visits")!;
  const canTotal = !m.distinct;
  const canCompare = m.key !== "uniques";
  const groupWord = stats.group;

  return (
    <section className="stats-chart" aria-labelledby="st-chart">
      <div className="stats-chart-head">
        <h2 id="st-chart">Over time</h2>
        {!all && (
          <label>
            <span className="visually-hidden">Show</span>
            <select value={m.key} onChange={(e) => setMetric(e.target.value as Metric)}>
              {metrics.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
          </label>
        )}
      </div>

      {all ? (
        <div className="stats-multiples">
          {metrics.map((x) => (
            <button key={x.key} type="button" className="stats-multiple" onClick={() => { setMetric(x.key); setAll(false); }}>
              <span className="stats-multiple-label">{x.label}</span>
              <span className="stats-multiple-value">
                {x.distinct
                  ? `up to ${fmt(Math.max(0, ...valuesFor(x.key, stats.series, visitors).filter((v): v is number => v !== null)))}`
                  : fmt(valuesFor(x.key, stats.series, visitors).reduce<number>((a, b) => a + (b ?? 0), 0))}
              </span>
              <Plot values={valuesFor(x.key, stats.series, visitors)} buckets={stats.series} group={stats.group}
                style={style} small />
              <span className="visually-hidden">Show this chart on its own</span>
            </button>
          ))}
        </div>
      ) : (
        <Single key={`${m.key}:${stats.since}:${stats.group}`} label={m.label} distinct={Boolean(m.distinct)} stats={stats}
          values={valuesFor(m.key, stats.series, visitors)}
          previous={compare && canCompare ? valuesFor(m.key, stats.previous, null) : null}
          style={style} total={show === "total" && canTotal} average={average} />
      )}

      <div className="stats-options">
        <Segmented label="Group by" value={group} onChange={(v) => onGroup(v as Group)}
          options={[...(stats.days <= HOUR_MAX_DAYS ? [["hour", "Hour"] as [string, string]] : []), ["day", "Day"], ["week", "Week"], ["month", "Month"]]} />
        <Segmented label="Style" value={style} onChange={(v) => setStyle(v as Style)}
          options={[["bars", "Bars"], ["line", "Line"]]} />
        {!all && (
          <Segmented label="Show" value={canTotal ? show : "each"} onChange={(v) => setShow(v as Show)}
            options={[["each", `Each ${groupWord}`], ["total", "Running total"]]} disabled={!canTotal} />
        )}
        {!all && (
          <>
            <label className="check">
              <input type="checkbox" checked={compare && canCompare} disabled={!canCompare} onChange={(e) => setCompare(e.target.checked)} />
              <span>Compare with the {fmt(stats.days)} {stats.days === 1 ? "day" : "days"} before</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={average} onChange={(e) => setAverage(e.target.checked)} />
              <span>Average line</span>
            </label>
          </>
        )}
        <label className="check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          <span>Show every chart at once</span>
        </label>
        {!all && m.distinct && (
          <p className="fine">
            {m.label} counts each person once per {groupWord}, so it can&apos;t be added into a running total.
            {m.key === "uniques" && " Vercel doesn't share the period before, so it can't be compared."}
          </p>
        )}
      </div>
      <p className="fine">
        Days run on Central time.
        {stats.group === "hour" && (stats.hourly_since
          ? ` Page views and visits by the hour start ${hourLabel(stats.hourly_since)}.`
          : " Page views and visits by the hour start with the next visit.")}
        {stats.days > HOUR_MAX_DAYS && ` Group by hour for ${HOUR_MAX_DAYS} days or less.`}
      </p>
    </section>
  );
}

function Segmented({ label, value, options, onChange, disabled }: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="stats-seg" role="group" aria-label={label}>
      <span className="stats-seg-label" aria-hidden="true">{label}</span>
      <div>
        {options.map(([v, text]) => (
          <button key={v} type="button" disabled={disabled} aria-pressed={v === value}
            className={v === value ? "on" : ""} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Single({ label, distinct, stats, values, previous, style, total, average }: {
  label: string;
  distinct: boolean;
  stats: Stats;
  values: (number | null)[];
  previous: (number | null)[] | null;
  style: Style;
  total: boolean;
  average: boolean;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const running = (v: (number | null)[]) => {
    let t = 0;
    return v.map((x) => (x === null ? null : (t += x)));
  };
  const shown = total ? running(values) : values;
  const prevShown = previous ? (total ? running(previous) : previous) : null;
  const known = values.filter((v): v is number => v !== null);
  const sum = known.reduce((a, b) => a + b, 0);
  const prevSum = previous ? previous.filter((v): v is number => v !== null).reduce((a, b) => a + b, 0) : null;
  const avg = known.length ? sum / known.length : 0;
  const lower = label.toLowerCase();
  const i = picked !== null && picked < shown.length ? picked : null;
  const change = prevSum !== null && prevSum > 0 ? Math.round(((sum - prevSum) / prevSum) * 100) : null;

  return (
    <>
      <p className="stats-readout" aria-live="polite">
        {i !== null ? (
          <>
            <b>{shown[i] === null ? "No data" : fmt(shown[i])}</b> {total ? `${lower} by` : `${lower} on`} {bucketLabel(stats.series[i].day, stats.group)}
            {prevShown && prevShown[i] !== null && prevShown[i] !== undefined && <span className="fine"> (before: {fmt(prevShown[i])})</span>}
          </>
        ) : distinct ? (
          <><b>{fmt(Math.max(0, ...known))}</b> {lower} on the busiest {stats.group}</>
        ) : (
          <>
            <b>{fmt(sum)}</b> {lower}
            {prevSum !== null && (
              <span className="fine"> vs {fmt(prevSum)} before{change !== null ? ` (${change > 0 ? "up" : change < 0 ? "down" : "even"}${change ? ` ${Math.abs(change)}%` : ""})` : ""}</span>
            )}
          </>
        )}
      </p>
      <Plot values={shown} previous={prevShown} buckets={stats.series} group={stats.group} style={style}
        average={average && !total ? avg : null} picked={i} onPick={setPicked} label={label} />
      {(previous || (average && !total)) && (
        <ul className="stats-legend" aria-label="Key">
          <li><span className="key now" aria-hidden="true" />This period</li>
          {previous && <li><span className="key before" aria-hidden="true" />The {fmt(stats.days)} {stats.days === 1 ? "day" : "days"} before</li>}
          {average && !total && <li><span className="key avg" aria-hidden="true" />Average, {fmt(Math.round(avg * 10) / 10)}</li>}
        </ul>
      )}
      <details className="stats-table">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{stats.group === "hour" ? "Hour" : stats.group === "day" ? "Day" : stats.group === "week" ? "Week of" : "Month"}</th>
              <th scope="col">{total ? `${label}, running total` : label}</th>
              {prevShown && <th scope="col">Before</th>}
            </tr>
          </thead>
          <tbody>
            {stats.series.map((b, k) => ({ b, k })).reverse().map(({ b, k }) => (
              <tr key={b.day}>
                <th scope="row">{stats.group === "month" || stats.group === "hour" ? bucketLabel(b.day, stats.group) : shortDay(b.day)}</th>
                <td>{shown[k] === null ? "No data" : fmt(shown[k])}</td>
                {prevShown && <td>{prevShown[k] === null || prevShown[k] === undefined ? "" : fmt(prevShown[k])}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

/** One axis, thin marks, rounded bar tops, 2px gaps; a muted dashed line for the period before. */
function Plot({ values, previous, buckets, group, style, average, picked, onPick, label, small }: {
  values: (number | null)[];
  previous?: (number | null)[] | null;
  buckets: Bucket[];
  group: Group;
  style: Style;
  average?: number | null;
  picked?: number | null;
  onPick?: (i: number | null) => void;
  label?: string;
  small?: boolean;
}) {
  const top = useMemo(() => {
    const all = [...values, ...(previous ?? [])].filter((v): v is number => v !== null);
    const rawMax = Math.max(1, ...all);
    // A round top for the axis: 1, 2 or 5 times a power of ten.
    const p = 10 ** Math.floor(Math.log10(rawMax));
    return [1, 2, 5, 10].map((k) => k * p).find((t) => t >= rawMax) ?? rawMax;
  }, [values, previous]);

  const W = 320;
  const H = small ? 48 : 130;
  const left = small ? 0 : 30;
  const n = Math.max(1, values.length);
  const slot = (W - left) / n;
  const gap = Math.min(2, slot * 0.25);
  const y = (v: number) => H - (v / top) * (H - 4);
  const cx = (i: number) => left + i * slot + slot / 2;

  const path = (vals: (number | null)[]) => {
    let d = "";
    let pen = false;
    vals.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${cx(i).toFixed(1)},${y(v).toFixed(1)} `;
      pen = true;
    });
    return d;
  };

  const ticks = small ? [] : [0, top / 2, top];
  const first = buckets[0]?.day;
  const last = buckets[buckets.length - 1]?.day;
  const tickLabel = (iso: string) => (group === "month" || group === "hour" ? bucketLabel(iso, group) : shortDay(iso));
  const highest = Math.max(0, ...values.filter((v): v is number => v !== null));

  return (
    <svg viewBox={`0 0 ${W} ${H + (small ? 2 : 18)}`} className={`stats-svg${small ? " small" : ""}`}
      role={small ? undefined : "img"} aria-hidden={small ? true : undefined}
      aria-label={small ? undefined : `${label} per ${group}, ${values.length} in all, highest ${fmt(highest)}`}
      onMouseLeave={onPick ? () => onPick(null) : undefined}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={W} y1={y(t) + 0.5} y2={y(t) + 0.5} className={t === 0 ? "stats-axis" : "stats-grid"} />
          <text x={left - 5} y={y(t) + 3} className="stats-tick" textAnchor="end">{compact.format(t)}</text>
        </g>
      ))}
      {small && <line x1="0" x2={W} y1={H + 0.5} y2={H + 0.5} className="stats-axis" />}

      {style === "bars" && values.map((v, i) => {
        if (v === null || v <= 0) return null;
        const h = Math.max(2, H - y(v));
        const x = left + i * slot + gap / 2;
        const w = Math.max(1, slot - gap);
        const r = Math.min(4, w / 2, h);
        return (
          <path key={i} className={`stats-bar${picked === i ? " on" : ""}`}
            d={`M${x},${H} V${H - h + r} Q${x},${H - h} ${x + r},${H - h} H${x + w - r} Q${x + w},${H - h} ${x + w},${H - h + r} V${H} Z`} />
        );
      })}
      {style === "line" && <path d={path(values)} className="stats-line" />}
      {previous && <path d={path(previous)} className="stats-line before" />}
      {average !== null && average !== undefined && (
        <line x1={left} x2={W} y1={y(average)} y2={y(average)} className="stats-avg" />
      )}
      {picked !== null && picked !== undefined && !small && (
        <line x1={cx(picked)} x2={cx(picked)} y1="0" y2={H} className="stats-cross" />
      )}
      {style === "line" && picked !== null && picked !== undefined && values[picked] !== null && (
        <circle cx={cx(picked)} cy={y(values[picked]!)} r="4" className="stats-dot" />
      )}

      {onPick && values.map((_, i) => (
        // Hit area: the whole column, taller than the mark.
        <rect key={`hit${i}`} x={left + i * slot} y="0" width={slot} height={H} fill="transparent"
          onMouseEnter={() => onPick(i)} onClick={() => onPick(i)} />
      ))}

      {!small && first && (
        <>
          <text x={left} y={H + 14} className="stats-tick">{tickLabel(first)}</text>
          {last !== first && <text x={W} y={H + 14} className="stats-tick" textAnchor="end">{tickLabel(last)}</text>}
        </>
      )}
    </svg>
  );
}
