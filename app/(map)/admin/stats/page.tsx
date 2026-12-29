"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarIcon, RefreshIcon } from "@/components/ActionIcons";
import { useAuth } from "@/components/AuthProvider";
import { roadsById, type RoadOnMap } from "@/lib/roadData";
import { getSupabase } from "@/lib/supabase";
import { statsDay } from "@/lib/time";
import { useOnReturn } from "@/lib/useOnReturn";
import { addDays, HOUR_MAX_DAYS, shortDay } from "@/lib/statsDates";
import { ChartCard } from "@/components/admin/stats/Chart";
import Feedback from "@/components/admin/stats/Feedback";
import { fmt, type Group, type Stats, type Visitors } from "@/components/admin/stats/shared";

/** "US" to "United States" (plan 44); Vercel gives two-letter codes. */
function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

const PAGE_LABEL: Record<string, string> = {
  map: "Map",
  road: "Road pages",
  group: "Group pages",
  groups: "Groups list",
  event: "Drives (events)",
  profile: "Profiles",
  people: "People",
  messages: "Messages",
  notifications: "Notifications",
  spots: "Your spots",
  about: "About",
  me: "Edit profile",
  join: "Invite links",
  signin: "Sign in",
  state: "State pages",
  sky: "Tonight card",
  weekend: "Good weekend card",
  other: "Other",
};

/** Where visits came from (18.1): one word each, counted at the start of a visit. */
const SOURCE_LABEL: Record<string, string> = {
  google: "Google",
  bing: "Bing",
  duckduckgo: "DuckDuckGo",
  other_search: "Other search engines",
  ai: "AI chats (ChatGPT and others)",
  reddit: "Reddit",
  facebook: "Facebook",
  instagram: "Instagram",
  x: "X (Twitter)",
  youtube: "YouTube",
  other_site: "Other sites and tagged links",
  direct: "Typed in, bookmarks, or apps",
};

interface Sources {
  since: string | null;
  sources: { source: string; visits: number }[];
}

/** When the admin's own visits stopped counting (13.17). */
const OWN_VISITS_OFF = "December 3, 2026";

const DEVICE_LABEL: Record<string, string> = { mobile: "Phones", desktop: "Computers", tablet: "Tablets" };

/** The open page reloads its numbers this often (plan 74). */
const REFRESH_MS = 60_000;

/** Time windows: days back from today (0 = all time), or a custom range. */
const PERIODS: { key: string; label: string; short?: string; days?: number }[] = [
  { key: "1", label: "Today", days: 1 },
  { key: "7", label: "7 days", short: "7d", days: 7 },
  { key: "14", label: "14 days", short: "14d", days: 14 },
  { key: "30", label: "30 days", short: "30d", days: 30 },
  { key: "90", label: "90 days", short: "90d", days: 90 },
  { key: "182", label: "6 months", short: "6m", days: 182 },
  { key: "365", label: "1 year", short: "1y", days: 365 },
  { key: "all", label: "All time", short: "All", days: 0 },
  { key: "custom", label: "Pick dates" },
];

interface Request {
  period: string;
  from: string;
  to: string;
  group: Group;
}

/** Site admin only (11.66, 11.68): traffic and what people are doing, as counts. */
export default function SiteStats() {
  const { ready, user } = useAuth();
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [req, setReq] = useState<Request>(() => ({ period: "30", from: addDays(statsDay(), -6), to: statsDay(), group: "day" }));
  const [stats, setStats] = useState<Stats | null>(null);
  const [visitors, setVisitors] = useState<Visitors | null>(null);
  const [sources, setSources] = useState<Sources | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [roads, setRoads] = useState<Record<string, RoadOnMap>>({});

  // Only the newest load may show: a slow one must not land on another period's numbers.
  const turn = useRef(0);
  const known = useRef(new Set<string>());

  /** `quiet`: the every-minute reload. It keeps what's shown until new numbers are in, and if it fails. */
  const load = useCallback(async (r: Request, quiet = false) => {
    const sb = getSupabase();
    if (!sb) return;
    const mine = ++turn.current;
    const old = () => mine !== turn.current;
    if (!quiet) {
      const { data: ok } = await sb.rpc("am_site_admin");
      if (old()) return;
      setAdmin(Boolean(ok));
      if (!ok) return;
      setBusy(true);
    }
    const preset = PERIODS.find((p) => p.key === r.period);
    const args = r.period === "custom"
      ? { p_from: r.from, p_to: r.to, p_group: r.group }
      : { p_days: preset?.days ?? 30, p_group: r.group };
    const { data, error: e } = await sb.rpc("admin_stats", args);
    if (old()) return;
    setBusy(false);
    if (e) {
      if (!quiet) setError("Couldn't load the stats. Try again in a moment.");
      return;
    }
    setError(null);
    const s = data as unknown as Stats; // admin_stats returns one JSON object in this shape
    setStats(s);
    setUpdated(new Date());

    // Where visits came from, for the same days (our own count, 18.1).
    sb.rpc("admin_visit_sources", { p_from: s.since, p_to: s.until }).then(
      ({ data: src }) => {
        if (!old() && (src || !quiet)) setSources((src as unknown as Sources) ?? null); // one JSON object in this shape
      },
      () => { if (!old() && !quiet) setSources(null); },
    );

    // Unique visitors come from Vercel through our own admin-only route.
    const { data: session } = await sb.auth.getSession();
    const token = session.session?.access_token;
    if (token) {
      const q = new URLSearchParams({ since: s.since, until: s.until, group: s.group });
      fetch(`/api/admin/visitors?${q}`, { headers: { Authorization: `Bearer ${token}` } })
        .then((res) => (res.ok || res.status === 502 ? (res.json() as Promise<Visitors>) : null))
        .then((v) => { if (!old() && (!quiet || (v && !v.error))) setVisitors(v ?? { configured: false }); })
        .catch(() => { if (!old() && !quiet) setVisitors({ configured: true, error: "Vercel did not answer" }); });
    }

    const ids = [...new Set([...s.roads.most_viewed, ...s.roads.most_reviewed].map((x) => x.road_id))]
      .filter((id) => !known.current.has(id));
    if (ids.length) {
      const found = await roadsById(ids);
      for (const id of Object.keys(found)) known.current.add(id);
      setRoads((m) => ({ ...m, ...found }));
    }
  }, []);

  useEffect(() => {
    if (ready && user) load(req);
    else if (ready) setAdmin(false);
  }, [ready, user, req, load]);

  // Fresh numbers every minute while the page is on screen, and on coming back to it.
  const live = ready && !!user && admin === true && !busy;
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load(req, true);
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [live, req, load]);
  useOnReturn(() => load(req, true), live);

  if (admin === null) return <div className="page narrow stats"><p>Loading...</p></div>;
  if (!admin) return <div className="page narrow"><h1>Not found</h1><p><Link href="/">Back to the roads</Link></p></div>;

  const roadName = (id: string) => roads[id]?.name ?? "A road";
  const roadNear = (id: string) => {
    const r = roads[id];
    return r?.near ? `near ${r.near}${r.state ? `, ${r.state}` : ""}` : null;
  };
  const uniquesOn = Boolean(visitors?.configured && !visitors.error);
  const periodWords = stats
    ? stats.days === 1 ? (stats.since === stats.today ? "today" : `on ${shortDay(stats.since)}`) : `in ${fmt(stats.days)} days`
    : "";

  return (
    <div className="page narrow stats">
      <div className="stats-head">
        <h1>Site stats</h1>
        <PeriodPicker req={req} onChange={setReq} firstDay={stats?.first_day} />
        {/* Reloads the same period now (11.99), without waiting for the minute. */}
        <button type="button" className="round-tool stats-refresh" aria-label="Refresh" title="Refresh. It also updates by itself every minute." aria-busy={busy} disabled={busy} onClick={() => load(req)}>
          <RefreshIcon />
        </button>
        <p className="fine stats-range">
          {/* Only the dates are read out: the time changes every minute. */}
          <span aria-live="polite">{busy || !stats ? "Loading..." : stats.since === stats.until
            ? shortDay(stats.since, true)
            : `${shortDay(stats.since, stats.since.slice(0, 4) !== stats.until.slice(0, 4))} to ${shortDay(stats.until, true)}`}</span>
          {!busy && updated && ` · updated ${updated.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`}
        </p>
      </div>

      {error && <p className="hint" role="alert">{error}</p>}
      {!stats ? (
        <p>Loading...</p>
      ) : (
        <>
          <ul className="stats-tiles" aria-label={`Headlines ${periodWords}`}>
            {uniquesOn && <Tile label="Unique visitors" value={visitors?.visitors ?? 0} />}
            <Tile label="Visits" value={stats.traffic.visits_period} />
            <Tile label="Page views" value={stats.traffic.views_period} />
            <Tile label="Active members" value={stats.people.active_period} />
            <Tile label="New members" value={stats.people.new_period} />
          </ul>

          <ChartCard stats={stats} visitors={uniquesOn ? visitors : null}
            group={req.group} onGroup={(g) => setReq({ ...req, group: g })} />

          <Feedback fresh={updated?.getTime() ?? 0} />

          <div className="stats-cards">
          <section aria-labelledby="st-traffic">
            <h2 id="st-traffic">Traffic</h2>
            <dl className="stats-list">
              {uniquesOn && (
                <Row label={`Unique visitors ${periodWords}`} value={visitors?.visitors ?? 0}
                  note={`${fmt(visitors?.pageviews)} page views on Vercel`} />
              )}
              <Row label="Visits today" value={stats.traffic.visits_today} />
              <Row label="Visits, last 7 days" value={stats.traffic.visits_7d} note={`${fmt(stats.traffic.member_visits_7d)} by members`} />
              <Row label={`New visitors ${periodWords}`} value={stats.traffic.new_visitors_period ?? 0} note="first visit on a device" />
              <Row label={`Returning visitors ${periodWords}`} value={stats.traffic.returning_visitors_period ?? 0}
                note="back on a later day, once a day" />
              <Row label="Page views today" value={stats.traffic.views_today} />
              <Row label="Page views, last 7 days" value={stats.traffic.views_7d} />
            </dl>
            {!uniquesOn && <VisitorsNote visitors={visitors} stats={stats} />}
            <details className="stats-how">
              <summary>How these are counted</summary>
              {uniquesOn && <VisitorsNote visitors={visitors} stats={stats} />}
              <p className="fine">
                {stats.traffic.counting_since
                  ? `Our own count started ${shortDay(stats.traffic.counting_since, true)}. `
                  : "Nothing counted yet. "}
                Counts are anonymous: only the kind of page, the hour, and one word for where a visit came from are kept, never who, where they are, or what device. A visit is
                one browser session, new or returning alike. A new visitor is a device&apos;s first visit; a returning
                visitor is a device back on a later day, counted once that day. The device keeps only the last day it
                visited, so clearing the browser makes it look new.
                {stats.traffic.visitors_since
                  ? ` New and returning visitors started ${shortDay(stats.traffic.visitors_since, true)}, so for a few weeks people who came before then show as new.`
                  : " New and returning visitors start with the next visit."}
                {" "}Browsers with Do Not Track or Global Privacy Control aren&apos;t counted.
              </p>
            </details>
          </section>

          {stats.traffic.pages.length > 0 && (
            <section aria-labelledby="st-pages">
              <h2 id="st-pages">Most viewed pages</h2>
              <Bars items={stats.traffic.pages.map((p) => ({ key: p.page, label: PAGE_LABEL[p.page] ?? p.page, value: p.views }))} />
            </section>
          )}
          {sources && (
            <section aria-labelledby="st-sources">
              <h2 id="st-sources">Where visits came from</h2>
              {sources.sources.length > 0 ? (
                <Bars items={sources.sources.map((x) => ({ key: x.source, label: SOURCE_LABEL[x.source] ?? x.source, value: x.visits }))} />
              ) : (
                <p className="fine">Nothing counted yet for these days.</p>
              )}
              <details className="stats-how">
                <summary>How these are counted</summary>
                <p className="fine">
                  {sources.since ? `Counted since ${shortDay(sources.since, true)}. ` : ""}
                  One word per visit, from the page that linked here, or from a <code>?ref=</code> tag on the link
                  (<code>?ref=reddit</code>), since apps often hide where a tap came from.
                </p>
              </details>
            </section>
          )}
          {uniquesOn && (visitors?.referrers?.length ?? 0) > 0 && (
            <section aria-labelledby="st-refs">
              <h2 id="st-refs">Where visitors came from, by Vercel</h2>
              <Bars items={visitors!.referrers!.map((r) => ({ key: r.name, label: r.name, value: r.visitors }))} />
            </section>
          )}
          {uniquesOn && (visitors?.devices?.length ?? 0) > 0 && (
            <section aria-labelledby="st-devices">
              <h2 id="st-devices">Phones and computers</h2>
              <Bars items={visitors!.devices!.map((d) => ({ key: d.name, label: DEVICE_LABEL[d.name] ?? d.name, value: d.visitors }))} />
            </section>
          )}
          {uniquesOn && (visitors?.countries?.length ?? 0) > 0 && (
            <section aria-labelledby="st-countries">
              <h2 id="st-countries">Countries</h2>
              <Bars items={visitors!.countries!.map((c) => ({ key: c.name, label: countryName(c.name), value: c.visitors }))} />
            </section>
          )}

          <section aria-labelledby="st-people">
            <h2 id="st-people">People</h2>
            <dl className="stats-list">
              <Row label="Accounts" value={stats.people.accounts} note={`${fmt(stats.people.profiles)} with a profile`} />
              <Row label="Private profiles" value={stats.people.private_profiles} />
              <Row label="New this week" value={stats.people.new_7d} />
              <Row label="Active today" value={stats.people.active_today} />
              <Row label="Active this week" value={stats.people.active_7d} />
              <Row label="Follows" value={stats.people.follows} />
              <Row label="Cars and bikes in garages" value={stats.people.vehicles} />
              <Row label="Photos" value={stats.people.photos} />
              <Row label="Push notifications on" value={stats.people.push_people}
                note={`${fmt(stats.people.push_devices)} ${stats.people.push_devices === 1 ? "device" : "devices"}`} />
            </dl>
            <p className="fine">Active means signed in, rated, posted, voted, saved, followed, joined, or read a chat that day.</p>
          </section>

          <section aria-labelledby="st-roads">
            <h2 id="st-roads">Roads</h2>
            <dl className="stats-list">
              <Row label="Reviews" value={stats.roads.reviews} note={`${fmt(stats.roads.reviews_7d)} this week`} />
              <Row label="Roads reviewed" value={stats.roads.roads_reviewed} />
              <Row label="Speed limit reports" value={stats.roads.speed_reports} />
              <Row label="Road checks waiting" value={stats.roads.checks_waiting} />
              <Row label="Road checks accepted" value={stats.roads.checks_accepted} />
            </dl>
            <h3>Most viewed roads {periodWords}</h3>
            {stats.roads.most_viewed.length === 0 ? (
              <p className="fine">None yet.</p>
            ) : (
              <ol className="stats-rank">
                {stats.roads.most_viewed.map((r) => (
                  <li key={r.road_id}>
                    <span><Link href={`/road/${r.road_id}`}>{roadName(r.road_id)}</Link>
                      {roadNear(r.road_id) && <span className="fine"> {roadNear(r.road_id)}</span>}</span>
                    <b>{fmt(r.views)}</b>
                  </li>
                ))}
              </ol>
            )}
            <h3>Most reviewed roads</h3>
            {stats.roads.most_reviewed.length === 0 ? (
              <p className="fine">None yet.</p>
            ) : (
              <ol className="stats-rank">
                {stats.roads.most_reviewed.map((r) => (
                  <li key={r.road_id}>
                    <span><Link href={`/road/${r.road_id}`}>{roadName(r.road_id)}</Link>
                      {roadNear(r.road_id) && <span className="fine"> {roadNear(r.road_id)}</span>}</span>
                    <b>{fmt(r.reviews)}</b>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section aria-labelledby="st-spots">
            <h2 id="st-spots">Spots and heads-ups</h2>
            <dl className="stats-list">
              <Row label="Spots saved" value={stats.spots.spots} />
              <Row label="On the public map" value={stats.spots.public} />
              <Row label="Waiting for you" value={stats.spots.waiting} />
              <Row label="Roads scored for members" value={stats.spots.scored_roads} />
              <Row label="Heads-ups up now" value={stats.spots.heads_ups_live} note={`${fmt(stats.spots.heads_ups)} ever`} />
              <Row label="Heads-ups this week" value={stats.spots.heads_ups_7d} />
            </dl>
            <p className="row">
              <Link href="/admin/spots" className="button ghost small">Review spots</Link>
              <Link href="/admin/roads" className="button ghost small">Review road checks</Link>
            </p>
          </section>

          <section aria-labelledby="st-groups">
            <h2 id="st-groups">Groups and chats</h2>
            <dl className="stats-list">
              <Row label="Groups" value={stats.groups.groups} note={`${fmt(stats.groups.public_groups)} public`} />
              <Row label="Group memberships" value={stats.groups.memberships} />
              <Row label="Drives coming up" value={stats.groups.events_upcoming} note={`${fmt(stats.groups.events)} ever`} />
              <Row label="RSVPs" value={stats.groups.rsvps} />
              <Row label="Messages this week" value={stats.groups.messages_7d} />
              <Row label={`Messages ${periodWords}`} value={stats.groups.messages_period} />
              <Row label="Chats with messages this week" value={stats.groups.chats_active_7d} />
              <Row label="Notifications this week" value={stats.notifications.sent_7d}
                note={`${fmt(stats.notifications.pushed_7d)} pushed`} />
            </dl>
          </section>

          <section aria-labelledby="st-top">
            <h2 id="st-top">Top contributors</h2>
            {stats.contributors.length === 0 ? (
              <p className="fine">None yet.</p>
            ) : (
              <ol className="stats-rank">
                {stats.contributors.map((c) => (
                  <li key={c.username}>
                    <span>
                      <Link href={`/u/${c.username}`}>{c.display_name}</Link>
                      <span className="fine">
                        {" "}{[
                          c.reviews ? `${fmt(c.reviews)} ${c.reviews === 1 ? "review" : "reviews"}` : null,
                          c.heads_ups ? `${fmt(c.heads_ups)} ${c.heads_ups === 1 ? "heads-up" : "heads-ups"}` : null,
                          c.public_spots ? `${fmt(c.public_spots)} public ${c.public_spots === 1 ? "spot" : "spots"}` : null,
                        ].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <b>{fmt(c.reviews + c.heads_ups + c.public_spots)}</b>
                  </li>
                ))}
              </ol>
            )}
            <p className="fine">Counts public things only: reviews, heads-ups, and spots on the public map.</p>
          </section>

          {stats.makes.length > 0 && (
            <section aria-labelledby="st-garage">
              <h2 id="st-garage">In the garages</h2>
              <Bars items={stats.makes.map((m) => ({ key: m.make, label: m.make, value: m.count }))} />
            </section>
          )}

          <CountMe />
          </div>
        </>
      )}
    </div>
  );
}

function PeriodPicker({ req, onChange, firstDay }: { req: Request; onChange: (r: Request) => void; firstDay?: string }) {
  const [from, setFrom] = useState(req.from);
  const [to, setTo] = useState(req.to);
  const today = statsDay();
  return (
    <div className="stats-period">
      <div className="stats-track" role="group" aria-label="Time window">
        {PERIODS.map((p) => (
          <button key={p.key} type="button" className={p.key === req.period ? "on" : undefined} aria-label={p.label} title={p.label}
            aria-pressed={p.key === req.period}
            onClick={() => {
              // Long windows read better by month, short ones by day.
              const days = p.days ?? 0;
              // Today reads best by the hour; the hour only goes up to 14 days.
              const group: Group = p.key === "custom" ? req.group
                : days === 1 ? "hour"
                : days === 0 || days > 200 ? (req.group === "day" || req.group === "hour" ? "month" : req.group)
                : days <= HOUR_MAX_DAYS ? (req.group === "hour" ? "hour" : "day")
                : req.group === "hour" ? "day" : req.group;
              onChange({ ...req, period: p.key, group });
            }}>
            {p.key === "custom" ? <CalendarIcon /> : p.short ?? p.label}
          </button>
        ))}
      </div>
      {req.period === "custom" && (
        <form className="stats-dates" onSubmit={(e) => {
          e.preventDefault();
          const span = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
          onChange({ ...req, from, to, group: req.group === "hour" && span > HOUR_MAX_DAYS ? "day" : req.group });
        }}>
          <label>
            <span>From</span>
            <input type="date" value={from} min={firstDay} max={to || today} required onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            <span>To</span>
            <input type="date" value={to} min={from} max={today} required onChange={(e) => setTo(e.target.value)} />
          </label>
          <button type="submit" className="button small">Show</button>
        </form>
      )}
    </div>
  );
}

function VisitorsNote({ visitors, stats }: { visitors: Visitors | null; stats: Stats }) {
  if (!visitors) return null;
  if (!visitors.configured) {
    return (
      <div className="stats-setup">
        <p><b>Unique visitors</b> come from Vercel Web Analytics, which isn&apos;t connected yet.</p>
        <ol>
          <li>In Vercel, open the sunday-line project, then Analytics, and turn on Web Analytics.</li>
          <li>Make an access token (Account settings, Tokens).</li>
          <li>Add it to the project&apos;s environment variables as <code>VERCEL_ANALYTICS_TOKEN</code> (and <code>VERCEL_ANALYTICS_TEAM</code> if the project is under a team), then redeploy.</li>
        </ol>
      </div>
    );
  }
  if (visitors.error) return <p className="fine warn">Unique visitors: Vercel didn&apos;t answer ({visitors.error}).</p>;
  const clipped = visitors.since && visitors.since > stats.since;
  return (
    <p className="fine">
      Unique visitors come from Vercel Web Analytics (no cookies; the same cleaned-up addresses).
      {clipped && ` Vercel keeps ${visitors.keepDays} days on this plan, so they start ${shortDay(visitors.since!)}.`}
    </p>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <li className="stats-tile">
      <span className="stats-tile-value">{fmt(value)}</span>
      <span className="stats-tile-label">{label}</span>
    </li>
  );
}

function Row({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <b>{fmt(value)}</b>
        {note && <span className="fine"> {note}</span>}
      </dd>
    </div>
  );
}

/** Horizontal bars with the number beside each; the list itself is the table view. */
function Bars({ items }: { items: { key: string; label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="stats-bars">
      {items.map((i) => (
        <li key={i.key}>
          <span className="stats-bars-label">{i.label}</span>
          <span className="stats-bars-track" aria-hidden="true">
            <span className="stats-bars-fill" style={{ width: `${Math.max(2, (i.value / max) * 100)}%` }} />
          </span>
          <b>{fmt(i.value)}</b>
        </li>
      ))}
    </ul>
  );
}


/** The admin's own visits (13.17): never counted, on any device they've signed in on. */
function CountMe() {
  return (
    <section aria-labelledby="st-me">
      <h2 id="st-me">Your own visits</h2>
      <p className="fine">
        Your visits aren&apos;t counted, in our count or Vercel&apos;s: never while you&apos;re signed in, and not on any
        device where you&apos;ve signed in, even after you sign out. This started {OWN_VISITS_OFF}. Counts from before then
        include yours and can&apos;t be separated, since they never held who visited. Vercel keeps only the last 30 days,
        so its numbers are free of yours a month after that.
      </p>
    </section>
  );
}
