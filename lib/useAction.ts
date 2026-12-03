"use client";

import { useCallback, useRef, useState } from "react";

/**
 * One button press that talks to the database: busy while it runs (a second
 * press does nothing), and a plain message if it fails, never silence.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  /** Runs fn; on an error (returned or thrown) shows `fail`. True if it worked. */
  const run = useCallback(async (fn: () => PromiseLike<{ error: unknown }>, fail: string): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      const { error } = await fn();
      if (error) setError(fail);
      return !error;
    } catch {
      setError(fail);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, error, setError, run };
}
