"use client";

import { useEffect, useRef, useState } from "react";
import { onAsk, typedIt, type Asked } from "@/lib/ask";

/** One popup for every question the app asks (lib/ask.ts), in the same glass as the menus. */
export default function AskDialog() {
  const [q, setQ] = useState<Asked | null>(null);
  const [typed, setTyped] = useState("");
  const box = useRef<HTMLDialogElement>(null);

  useEffect(() => onAsk((next) => {
    setTyped("");
    setQ((before) => {
      before?.answer(false);
      return next;
    });
  }), []);
  useEffect(() => {
    if (q && !box.current?.open) box.current?.showModal();
  }, [q]);

  if (!q) return null;
  const done = (yes: boolean) => {
    box.current?.close();
    setQ(null);
    q.answer(yes);
  };
  const ready = !q.mustType || typedIt(typed, q.mustType);
  return (
    <dialog
      ref={box}
      className="ask"
      aria-labelledby="ask-text"
      onCancel={(e) => { e.preventDefault(); done(false); }}
      onClick={(e) => { if (e.target === box.current) done(false); }}
    >
      <form onSubmit={(e) => { e.preventDefault(); if (ready) done(true); }}>
        <p id="ask-text">{q.text}</p>
        {q.mustType && (
          <label>
            <span>Type <b>{q.mustType}</b> to confirm</span>
            <input value={typed} autoComplete="off" autoCapitalize="off" onChange={(e) => setTyped(e.target.value)} />
          </label>
        )}
        {q.copy && <input readOnly value={q.copy} aria-label="Link" onFocus={(e) => e.target.select()} />}
        <div className="ask-row">
          {!q.copy && <button type="button" className="button ghost" onClick={() => done(false)}>Cancel</button>}
          <button type="submit" className={`button${q.danger ? " danger" : ""}`} disabled={!ready}>{q.ok}</button>
        </div>
      </form>
    </dialog>
  );
}
