"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "./AuthProvider";
import { CONTACT_EMAIL } from "@/lib/config";
import { deviceWords, FEEDBACK_KINDS, FEEDBACK_MAX, feedbackPage, onFeedback, pageWords, type FeedbackKind } from "@/lib/feedback";
import { getSupabase } from "@/lib/supabase";

const PLACEHOLDER: Record<FeedbackKind, string> = {
  bug: "What went wrong, and what were you doing?",
  idea: "What would make Sunday Line better?",
  other: "What's on your mind?",
};

/**
 * Send feedback or report a bug (plan 162), over whatever page you're on, in
 * the same glass as the menus. No account needed. What's typed stays if the
 * form is closed by accident, until it's sent.
 */
export default function FeedbackDialog() {
  const { user, profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [text, setText] = useState("");
  const [about, setAbout] = useState<{ page: string; road?: string; device: string }>({ page: "map", device: "" });
  const [state, setState] = useState<"writing" | "sending" | "sent">("writing");
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDialogElement>(null);

  useEffect(() => onFeedback((k) => {
    setKind(k);
    setAbout({
      ...feedbackPage(location.pathname),
      device: deviceWords(navigator.userAgent, navigator.maxTouchPoints, document.documentElement.classList.contains("app-on")),
    });
    setError(null);
    setState("writing");
    setOpen(true);
  }), []);
  useEffect(() => {
    if (open && !box.current?.open) box.current?.showModal();
  }, [open]);

  if (!open) return null;
  const close = () => {
    box.current?.close();
    setOpen(false);
  };
  const ready = text.trim().length >= 3 && state === "writing";

  async function send() {
    setState("sending");
    setError(null);
    const { error: e } = (await getSupabase()?.rpc("send_feedback", {
      p_kind: kind, p_body: text.trim(), p_page: about.page, p_road: about.road, p_device: about.device,
    }).then((r) => r, () => ({ error: { code: "" } }))) ?? { error: { code: "" } };
    if (e) {
      setState("writing");
      setError(e.code === "54000"
        ? `That's the limit for today. You can still email ${CONTACT_EMAIL}.`
        : "Couldn't send. Check your connection and try again.");
      return;
    }
    setText("");
    setState("sent");
  }

  return (
    <dialog
      ref={box}
      className="ask feedback"
      aria-labelledby="feedback-title"
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === box.current) close(); }}
    >
      {state === "sent" ? (
        <div role="status">
          <h2 id="feedback-title">Thanks, it&apos;s in</h2>
          <p>Every one gets read.</p>
          <div className="ask-row"><button type="button" className="button" onClick={close}>Done</button></div>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (ready) send(); }}>
          <h2 id="feedback-title">Send feedback</h2>
          <div className="seg" role="group" aria-label="What is it?">
            {FEEDBACK_KINDS.map((k) => (
              <button key={k.kind} type="button" aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)}>{k.label}</button>
            ))}
          </div>
          <textarea value={text} rows={5} maxLength={FEEDBACK_MAX} aria-label="Your feedback" placeholder={PLACEHOLDER[kind]}
            onChange={(e) => setText(e.target.value)} />
          <p className="fine">
            {user && profile
              ? `Sent as @${profile.username}, so we can message you back. `
              : <>You&apos;re not signed in, so we can&apos;t write back. Want an answer? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. </>}
            Sent with it: that you were on {pageWords(about.page)}, and your device ({about.device}). Never your location.
          </p>
          {error && <p className="fine warn" role="alert">{error}</p>}
          <div className="ask-row">
            <button type="button" className="button ghost" onClick={close}>Cancel</button>
            <button type="submit" className="button" disabled={!ready}>{state === "sending" ? "Sending..." : "Send"}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}
