/** Street addresses for the trip form (plan 151) and the map's search (plan 170), looked up by the US Census Bureau through this site's own address (app/api/address). */
type LL = [number, number];

export interface AddressHit {
  label: string;
  point: LL;
}

/** An address someone typed, tidied, or null for something that can't be one. */
export function addressAsked(body: unknown): string | null {
  const { address } = (body ?? {}) as { address?: unknown };
  if (typeof address !== "string") return null;
  const a = address.normalize("NFKC").replace(/[^\p{L}\p{N} ,.'#/&-]+/gu, " ").replace(/\s+/g, " ").trim();
  return a.length >= 6 && a.length <= 120 && /^\d/.test(a) && /\p{L}/u.test(a) ? a : null;
}

const KEEP_UPPER = /^(N|S|E|W|NE|NW|SE|SW|US|SR|CR|FM|PO)$/;
/** "1600 PENNSYLVANIA AVE NW" -> "1600 Pennsylvania Ave NW". */
const tidy = (s: string) => s.trim().split(/\s+/).map((w) => (KEEP_UPPER.test(w) ? w : w.toLowerCase().replace(/(^|[-'/])\p{L}/gu, (c) => c.toUpperCase()))).join(" ");

/** The Census Bureau's answer as places: "1600 Pennsylvania Ave NW, Washington, DC 20500". */
export function addressHits(answer: unknown): AddressHit[] {
  const list = (answer as { result?: { addressMatches?: unknown } } | null)?.result?.addressMatches;
  if (!Array.isArray(list)) return [];
  const out: AddressHit[] = [];
  for (const m of list as { matchedAddress?: unknown; coordinates?: { x?: unknown; y?: unknown } }[]) {
    const x = m?.coordinates?.x, y = m?.coordinates?.y;
    if (typeof m?.matchedAddress !== "string" || typeof x !== "number" || typeof y !== "number") continue;
    const parts = m.matchedAddress.split(",").map((s) => s.trim());
    if (parts.length < 3) continue;
    const [street, city, ...rest] = parts;
    const label = `${tidy(street)}, ${tidy(city)}, ${rest.join(" ")}`;
    if (!out.some((h) => h.label === label)) out.push({ label, point: [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5] });
  }
  return out.slice(0, 5);
}

/** Looks an address up. Only on a tap: nothing typed is sent before that. Throws when it can't be asked. */
export async function findAddress(address: string): Promise<AddressHit[]> {
  const res = await fetch("/api/address", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address }) });
  if (res.status === 400) return [];
  if (!res.ok) throw new Error(`address: ${res.status}`);
  return ((await res.json()) as { hits: AddressHit[] }).hits;
}
