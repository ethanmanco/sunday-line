"use client";

/** The admin stats chart: one or every metric, as bars or a line, against the period before (13.20, plan 111). */
import { useState } from "react";
import { bucketLabel, HOUR_MAX_DAYS, hourLabel, shortDay } from "@/lib/statsDates";
import { MiniPlot, Plot, type Style, type Values } from "./Plot";
import { fmt, METRICS, type Bucket, type Group, type Metric, type Stats, type Visitors } from "./shared";

type Show = "each" | "total";

/** One value per bucket; unique visitors are matched to our buckets by date (null before Vercel's data starts). */
function valuesFor(metric: Metric, buckets: Bucket[], visitors: Visitors | null): Values {
  if (metric !== "uniques") return buckets.map((b) => (b.future ? null : b[metric] ?? 0));
  const since = visitors?.since ?? "";
  const out: Values = buckets.map((_, k) => {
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
              <MiniPlot values={valuesFor(x.key, stats.series, visitors)} style={style} />
              <span className="visually-hidden">Show this chart on its own</span>
            </button>
          ))}
        </div>
      ) : (
        <Single key={`${m.key}:${stats.since}:${stats.group}`} metric={m} metrics={metrics} stats={stats} visitors={visitors}
          compare={compare && canCompare} style={style} total={show === "total" && canTotal} average={average} />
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
              <span>Compare with the {stats.days === 1 ? "day" : `${fmt(stats.days)} days`} before</span>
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
      <div className="stats-track">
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

/** When a metric started being counted: before it, a comparison would be against nothing. */
function countedSince(metric: Metric, stats: Stats): string {
  if (metric === "uniques") return "9999";
  if (metric !== "visits" && metric !== "views" && metric !== "new_visitors" && metric !== "returning_visitors") return "";
  if (stats.group === "hour") return stats.hourly_since?.slice(0, 10) ?? "9999";
  const t = stats.traffic;
  return (metric === "visits" || metric === "views" ? t.counting_since : t.visitors_since) ?? "9999";
}

const sumOf = (v: Values) => v.reduce<number>((a, b) => a + (b ?? 0), 0);

function Single({ metric, metrics, stats, visitors, compare, style, total, average }: {
  metric: (typeof METRICS)[number];
  metrics: typeof METRICS;
  stats: Stats;
  visitors: Visitors | null;
  compare: boolean;
  style: Style;
  total: boolean;
  average: boolean;
}) {
  const { key, label, distinct } = metric;
  const { group, series } = stats;
  const running = (v: Values): Values => {
    let t = 0;
    return v.map((x) => (x === null ? null : (t += x)));
  };
  const byMetric = metrics.map((x) => ({ ...x, values: valuesFor(x.key, series, visitors) }));
  const values = byMetric.find((x) => x.key === key)!.values;
  const before = key === "uniques" ? null : valuesFor(key, stats.previous, null);
  const shown = total ? running(values) : values;
  const prevShown = compare && before ? (total ? running(before) : before) : null;

  // Today (or this hour) is still filling up, so it stays out of the average.
  const current = stats.until === stats.today ? series.reduce((at, b, k) => (b.future ? at : k), -1) : -1;
  const whole = values.filter((v, k): v is number => v !== null && (k !== current || series.length === 1));
  const avg = whole.length ? sumOf(whole) / whole.length : 0;
  const avgText = fmt(avg >= 10 ? Math.round(avg) : Math.round(avg * 10) / 10);
  const best = values.reduce<number>((at, v, k) => ((v ?? 0) > (at < 0 ? 0 : values[at] ?? 0) ? k : at), -1);
  // Only as far as this period has got: this morning against yesterday's morning, not all of yesterday.
  const prevSum = before && stats.previous_since >= countedSince(key, stats) ? sumOf(before.filter((_, k) => (values[k] ?? null) !== null)) : null;
  const change = prevSum ? Math.round(((sumOf(values) - prevSum) / prevSum) * 100) : null;
  const daysBefore = `The ${stats.days === 1 ? "day" : `${fmt(stats.days)} days`} before`;

  const details = (i: number) => {
    const rows = byMetric
      .map((x) => ({ key: x.key as string, label: x.label, value: (x.key === key ? shown : x.values)[i] ?? 0, main: x.key === key }))
      .filter((d) => d.main || d.value > 0)
      .sort((a, b) => Number(b.main) - Number(a.main));
    if (total) rows[0].label = `${label}, total so far`;
    const was = prevShown?.[i];
    if (was !== null && was !== undefined) rows.splice(1, 0, { key: "before", label: "Before", value: was, main: false });
    return rows;
  };

  return (
    <>
      <dl className="stats-facts">
        {!distinct && <Fact label="In all" value={fmt(sumOf(values))} />}
        {!distinct && change !== null && (
          <Fact label={daysBefore} value={fmt(prevSum)} note={change === 0 ? "same" : `${change > 0 ? "up" : "down"} ${fmt(Math.abs(change))}%`} up={change > 0} />
        )}
        {series.length > 1 && <Fact label={`Average per ${group}`} value={avgText} />}
        {series.length > 1 && best >= 0 && <Fact label={`Busiest ${group}`} value={fmt(values[best])} note={bucketLabel(series[best].day, group).replace("the week of ", "")} />}
        {series.length > 1 && current >= 0 && <Fact label={group === "day" ? "So far today" : `So far this ${group}`} value={fmt(values[current])} />}
      </dl>
      <Plot values={shown} previous={prevShown} buckets={series} group={group} style={style}
        average={average && !total ? avg : null} current={total ? -1 : current} label={label} details={details} />
      {(prevShown || (average && !total)) && (
        <ul className="stats-legend" aria-label="Key">
          <li><span className="key now" aria-hidden="true" />This period</li>
          {prevShown && <li><span className="key before" aria-hidden="true" />{daysBefore}</li>}
          {average && !total && <li><span className="key avg" aria-hidden="true" />Average, {avgText}</li>}
        </ul>
      )}
      <details className="stats-table">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{group === "hour" ? "Hour" : group === "day" ? "Day" : group === "week" ? "Week of" : "Month"}</th>
              <th scope="col">{total ? `${label}, running total` : label}</th>
              {prevShown && <th scope="col">Before</th>}
            </tr>
          </thead>
          <tbody>
            {series.map((b, k) => ({ b, k })).reverse().map(({ b, k }) => (
              <tr key={b.day}>
                <th scope="row">{group === "month" || group === "hour" ? bucketLabel(b.day, group) : shortDay(b.day)}</th>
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

function Fact({ label, value, note, up }: { label: string; value: string; note?: string; up?: boolean }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd><b>{value}</b>{note && <span className={up ? "up" : undefined}> {note}</span>}</dd>
    </div>
  );
}
