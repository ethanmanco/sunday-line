"use client";

import { useCallback, useRef, useState } from "react";

/** What to say when it fails: fixed words, or words picked by the error. */
export type FailText = string | ((error: { message?: string | null } | null) => string);

/**
 * One button press that talks to the database: busy while it runs (a second
 * press does nothing), and a plain message if it fails, never silence.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  /** Runs fn; on an error (returned or thrown) shows `fail`. True if it worked. */
  const run = useCallback(async (fn: () => PromiseLike<{ error: unknown }>, fail: FailText): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    const say = (e: unknown) => setError(typeof fail === "string" ? fail : fail(e as { message?: string | null } | null));
    try {
      const { error } = await fn();
      if (error) say(error);
      return !error;
    } catch (e) {
      say(e);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, error, setError, run };
}
