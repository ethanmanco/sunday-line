"use client";

import { useEffect, useState } from "react";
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
type Rating = Partial<Record<TruthKey, number | null>> & { note?: string | null };

/**
 * Site admin only: rate a road you know, to check the scores against.
 * The ratings stay private (only the admin can read them) and change no score.
 */
export default function TruthRating({ roadId }: { roadId: string }) {
  const admin = useSiteAdmin();
  const [rating, setRating] = useState<Rating>({});
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error" | "off">("idle");

  useEffect(() => {
    const sb = getSupabase();
    if (!admin || !sb) return;
    let live = true;
    sb.from("truth_ratings").select("*").eq("road_id", roadId).maybeSingle().then(({ data, error }) => {
      if (!live) return;
      if (error) return setState("off"); // not set up yet
      setRating(data ?? {});
      setNote(data?.note ?? "");
      setState("idle");
    });
    return () => {
      live = false;
    };
  }, [admin, roadId]);

  if (!admin || state === "off") return null;

  async function save(next: Rating, nextNote = note) {
    const sb = getSupabase();
    if (!sb) return;
    setRating(next);
    setState("saving");
    const row = {
      road_id: roadId,
      ...Object.fromEntries(TRUTH_PARTS.map((p) => [p.key, next[p.key] ?? null])),
      note: nextNote.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { error } = await sb.from("truth_ratings").upsert(row);
    setState(error ? "error" : "saved");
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
            <legend>{p.label} <span className="fine">(1 {p.low}, 5 {p.high})</span></legend>
            {"hint" in p && <p className="fine">{p.hint}</p>}
            <div className="seg">
              {[1, 2, 3, 4, 5].map((v) => (
                <button key={v} type="button" aria-pressed={rating[p.key] === v}
                  onClick={() => save({ ...rating, [p.key]: rating[p.key] === v ? null : v })}>
                  {v}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
        <label>
          <span>Note (what the scores get wrong)</span>
          <textarea value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} onBlur={() => save(rating, note)} />
        </label>
      </div>
      <p className="fine" aria-live="polite">
        {state === "saving" ? "Saving..." : state === "saved" ? "Saved." : state === "error" ? "Couldn't save. Try again." : ""}
      </p>
    </section>
  );
}
