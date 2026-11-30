// A small cache in the server's own memory (12.8). A server that handles many
// requests keeps it between them, so it saves downloads without writing to
// Vercel's shared Runtime Cache, where one road square costs dozens of writes.

export interface MemoryCache<T> {
  get(key: string): Promise<T>;
}

/**
 * Loads each key once and keeps the newest `max` of them for `ttlMs`. Requests
 * for the same key at the same time share one load. A failed load isn't kept.
 */
export function memoryCache<T>(load: (key: string) => Promise<T>, max: number, ttlMs: number, now: () => number = Date.now): MemoryCache<T> {
  const held = new Map<string, { at: number; value: Promise<T> }>();
  return {
    get(key) {
      const hit = held.get(key);
      held.delete(key);
      if (hit && now() - hit.at < ttlMs) {
        // Back to the end of the line: the least recently used goes first.
        held.set(key, hit);
        return hit.value;
      }
      const entry = { at: now(), value: load(key) };
      held.set(key, entry);
      entry.value.catch(() => { if (held.get(key) === entry) held.delete(key); });
      for (const oldest of held.keys()) {
        if (held.size <= max) break;
        held.delete(oldest);
      }
      return entry.value;
    },
  };
}
