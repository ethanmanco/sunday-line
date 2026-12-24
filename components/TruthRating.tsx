"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { useSiteAdmin } from "@/lib/useSiteAdmin";

/** The parts the admin rates, with what 1 and 5 mean (plan 14.1). */
export const TRUTH_PARTS = [
  { key: "overall", label: "As a driver's road", low: "skip it", high: "send a friend" },
  { key: "twisty", label: "Twisty", low: "straight", high: "very twisty" },
  // Speed is how much the limit holds you back from the pace the curves allow (plan 14.6).
  {
    key: "speed", label: "Speed", low: "the limit holds you way back", high: "the limit never holds you back",
    hint: "Slowing for curves (yellow warning signs included) counts for Twisty, not Speed.",
  },
  { key: "pavement", label: "Pavement", low: "rough", high: "smooth" },
  { key: "flow", label: "Flow", low: "stop and go", high: "never stop" },
] as const;

export type TruthKey = (typeof TRUTH_PARTS)[number]["key"];
const sentence = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

type Rating = Partial<Record<TruthKey, number | null>> & { note?: string | null };

/**
 * Site admin only: rate a road you know, to check the scores against.
 * The ratings stay private (only the admin can read them) and change no score.
 */
export default function TruthRating({ roadId }: { roadId: string }) {
  const admin = useSiteAdmin();
  const [rating, setRating] = useState<Rating>({});
  const [note, setNote] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error" | "off">("idle");
  // Saves go one at a time, in order.
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const sb = getSupabase();
    if (!admin || !sb) return;
    let live = true;
    sb.from("truth_ratings").select("*").eq("road_id", roadId).maybeSingle().then(({ data, error }) => {
      if (!live) return;
      if (error) return setState("off"); // not set up yet
      setRating(data ?? {});
      setNote(data?.note ?? "");
      setSavedNote(data?.note ?? "");
      setLoaded(true);
      setState("idle");
    });
    return () => {
      live = false;
    };
  }, [admin, roadId]);

  if (!admin || state === "off") return null;

  /** Save only what changed; the rest of the saved rating stays as it is. */
  function save(part: Rating) {
    const sb = getSupabase();
    if (!sb) return;
    setState("saving");
    queue.current = queue.current.then(async () => {
      const { error } = await sb.from("truth_ratings").upsert({ road_id: roadId, ...part, updated_at: new Date().toISOString() });
      setState(error ? "error" : "saved");
      if (!error && part.note !== undefined) setSavedNote(part.note ?? "");
    });
  }

  function rate(key: TruthKey, v: number) {
    const value = rating[key] === v ? null : v;
    setRating({ ...rating, [key]: value });
    save({ [key]: value });
  }

  function saveNote() {
    const text = note.trim();
    if (text !== savedNote.trim()) save({ note: text || null });
  }

  return (
    <section className="truth" aria-label="Your rating">
      <h2>Your rating</h2>
      <p className="fine">
        Only you see this. It changes no score: it&apos;s what the scores get checked against.{" "}
        <Link href="/admin/ratings">All your ratings</Link>
      </p>
      <div className="form rate">
        {TRUTH_PARTS.map((p) => (
          <fieldset key={p.key}>
            <legend>{p.label}</legend>
            {"hint" in p && <p className="rate-hint">{p.hint}</p>}
            <div className="scale">
              {[1, 2, 3, 4, 5].map((v) => (
                <button key={v} type="button" disabled={!loaded} aria-pressed={rating[p.key] === v} onClick={() => rate(p.key, v)}
                  aria-label={v === 1 ? `1, ${p.low}` : v === 5 ? `5, ${p.high}` : undefined}>
                  {v}
                </button>
              ))}
            </div>
            <p className="scale-ends" aria-hidden="true"><span>{sentence(p.low)}</span><span>{sentence(p.high)}</span></p>
          </fieldset>
        ))}
        <label>
          <span>Note (what the scores get wrong)</span>
          <textarea value={note} maxLength={500} rows={2} disabled={!loaded} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} />
        </label>
      </div>
      <p className="fine" aria-live="polite">
        {state === "saving" ? "Saving..." : state === "saved" ? "Saved." : state === "error" ? "Couldn't save. Try again." : ""}
      </p>
    </section>
  );
}
