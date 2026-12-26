"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FEEDBACK_LABEL, pageWords, type FeedbackKind } from "@/lib/feedback";
import { roadNames } from "@/lib/roadData";
import { getSupabase } from "@/lib/supabase";
import { agoWords } from "@/lib/time";
import { fmt } from "./shared";

interface Item {
  id: string;
  kind: FeedbackKind;
  body: string;
  page: string | null;
  road_id: string | null;
  device: string | null;
  created_at: string;
  done_at: string | null;
  username: string | null;
  display_name: string | null;
}
interface Loaded {
  open: number;
  total: number;
  items: Item[];
}

const STEP = 20;

/**
 * Every piece of feedback and bug report (plan 162), newest first, for the site
 * admin. All of it whatever the page's dates: it's a history, not a count.
 * `fresh` changes when the page reloads its numbers, and this reloads with it.
 */
export default function Feedback({ fresh }: { fresh: number }) {
  const [openOnly, setOpenOnly] = useState(true);
  const [limit, setLimit] = useState(STEP);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [roads, setRoads] = useState<Record<string, string>>({});
  const box = useRef<HTMLElement>(null);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    const mine = ++turn.current;
    const { data: got, error } = await sb.rpc("admin_feedback", { p_open: openOnly, p_limit: limit });
    if (mine !== turn.current) return;
    setFailed(!!error);
    if (error) return;
    const now = got as unknown as Loaded; // admin_feedback returns one JSON object in this shape
    setData(now);
    const ids = [...new Set(now.items.map((i) => i.road_id).filter((x): x is string => !!x))];
    if (ids.length) {
      const names = await roadNames(ids);
      setRoads((r) => ({ ...r, ...names }));
    }
  }, [openOnly, limit]);

  useEffect(() => {
    load();
  }, [load, fresh]);

  // A notification opens the page here.
  const loaded = data !== null;
  useEffect(() => {
    if (loaded && location.hash === "#feedback") box.current?.scrollIntoView({ block: "start" });
  }, [loaded]);

  async function mark(id: string, done: boolean) {
    const { error } = (await getSupabase()?.rpc("admin_feedback_done", { p_id: id, p_done: done })) ?? {};
    setFailed(!!error);
    if (!error) load();
  }

  const all = data ? (openOnly ? data.open : data.total) : 0;
  return (
    <section ref={box} id="feedback" className="stats-feedback" aria-labelledby="st-feedback">
      <div className="stats-feedback-head">
        <h2 id="st-feedback">Feedback and bugs</h2>
        {data && data.total > 0 && (
          <div className="seg" role="group" aria-label="Which ones">
            <button type="button" aria-pressed={openOnly} onClick={() => { setOpenOnly(true); setLimit(STEP); }}>Open ({fmt(data.open)})</button>
            <button type="button" aria-pressed={!openOnly} onClick={() => { setOpenOnly(false); setLimit(STEP); }}>All ({fmt(data.total)})</button>
          </div>
        )}
      </div>
      {failed && <p className="fine warn" role="alert">Couldn&apos;t reach the feedback. Try again in a moment.</p>}
      {!data ? (
        !failed && <p className="fine">Loading...</p>
      ) : data.items.length === 0 ? (
        <p className="fine">{data.total === 0 ? "None yet. People can send it from the menu under their picture, or from the About page." : "Nothing open. All of it is under All."}</p>
      ) : (
        <ul>
          {data.items.map((f) => (
            <li key={f.id} className={f.done_at ? "done" : undefined}>
              <p className="stats-feedback-by">
                <b className="stats-feedback-kind">{FEEDBACK_LABEL[f.kind]}</b>
                <span className="fine">
                  {f.username ? <Link href={`/u/${f.username}`}>{f.display_name}</Link> : "Someone signed out"}
                  {" · "}<time dateTime={f.created_at} title={new Date(f.created_at).toLocaleString()}>{agoWords(f.created_at)}</time>
                </span>
              </p>
              <p className="stats-feedback-body">{f.body}</p>
              <p className="fine">
                {f.road_id ? <>On <Link href={`/road/${f.road_id}`}>{roads[f.road_id] ?? "a road page"}</Link></> : `On ${pageWords(f.page)}`}
                {f.device && ` · ${f.device}`}
              </p>
              <button type="button" className="button ghost small" onClick={() => mark(f.id, !f.done_at)}>
                {f.done_at ? "Open again" : "Mark done"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {data && data.items.length < all && (
        <button type="button" className="button ghost small" onClick={() => setLimit(limit + STEP)}>Show more</button>
      )}
    </section>
  );
}
