// The link that opens the map at a city: "/#near=-82.5569,35.5707,Asheville".
// After the #, so it never reaches a server or the visitor counts.

export const mapLink = (c: { lng: number; lat: number; name: string }): string => `/#near=${c.lng},${c.lat},${encodeURIComponent(c.name)}`;

/** The place in such a link, or null. A name is letters only: it shows in the app. */
export function readStart(hash: string): { point: [number, number]; name: string } | null {
  const m = /^#near=(-?\d{1,3}(?:\.\d{1,6})?),(-?\d{1,2}(?:\.\d{1,6})?),([^,]{1,120})$/.exec(hash);
  if (!m) return null;
  let name: string;
  try {
    name = decodeURIComponent(m[3]);
  } catch {
    return null;
  }
  const lng = Number(m[1]), lat = Number(m[2]);
  if (lng < -180 || lng > -60 || lat < 15 || lat > 72 || !/^[\p{L}][\p{L} .'-]{0,39}$/u.test(name)) return null;
  return { point: [lng, lat], name };
}
