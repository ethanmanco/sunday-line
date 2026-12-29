/** Says when one address on the internet has asked more than `max` times in the last minute, on this server. In memory only. */
export function askLimit(max: number): (req: Request) => boolean {
  const asks = new Map<string, { n: number; until: number }>();
  return (req) => {
    const who = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
    const now = Date.now();
    if (asks.size > 2000) for (const [k, v] of asks) if (v.until < now) asks.delete(k);
    const a = asks.get(who);
    if (!a || a.until < now) {
      asks.set(who, { n: 1, until: now + 60_000 });
      return false;
    }
    return ++a.n > max;
  };
}
