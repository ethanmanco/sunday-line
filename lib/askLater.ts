// For something the app would like to know but must not wait long for: the
// members' road checks, which come from the database while the roads come from
// files. A dead connection can leave a question hanging for minutes.

export interface AskLater<T> {
  /** The answer, or `without` if it isn't here within `waitMs`. Asks again if the last try failed a while ago. */
  get(): Promise<T>;
  /** The answer if it has come, without asking. */
  got(): T | null;
  /** Calls `f` once when the answer comes, however late (at once if it's here). Returns a way to stop. */
  onAnswer(f: (answer: T) => void): () => void;
}

/** Keeps the first answer `ask` gives. A failure isn't kept: after `retryMs`, the next `get` asks again. */
export function askLater<T>(ask: () => Promise<T>, without: T, waitMs: number, retryMs: number): AskLater<T> {
  let answer: { value: T } | null = null;
  let asking: Promise<T> | null = null;
  let askedAt = 0;
  const waiting = new Set<(answer: T) => void>();
  return {
    get() {
      if (answer) return Promise.resolve(answer.value);
      if (asking && Date.now() - askedAt < retryMs) return asking;
      askedAt = Date.now();
      const reply = ask().then((value) => {
        answer ??= { value };
        for (const f of waiting) f(answer.value);
        waiting.clear();
        return answer.value;
      }).catch(() => without);
      asking = Promise.race([reply, new Promise<T>((r) => setTimeout(() => r(without), waitMs))]);
      return asking;
    },
    got: () => answer?.value ?? null,
    onAnswer(f) {
      if (answer) f(answer.value);
      else waiting.add(f);
      return () => void waiting.delete(f);
    },
  };
}
