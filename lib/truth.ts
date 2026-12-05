/** Agreement between the admin's ratings and the scores (plan 14.1). */

/** Ranks from 1, ties sharing their average rank. */
export function ranks(xs: number[]): number[] {
  const order = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) out[order[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

/** Spearman's rank correlation, -1 to 1, or null with under 5 pairs or no spread. */
export function spearman(a: number[], b: number[]): number | null {
  if (a.length !== b.length || a.length < 5) return null;
  const ra = ranks(a), rb = ranks(b);
  const mean = (r: number[]) => r.reduce((s, x) => s + x, 0) / r.length;
  const ma = mean(ra), mb = mean(rb);
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < ra.length; i++) {
    num += (ra[i] - ma) * (rb[i] - mb);
    da += (ra[i] - ma) ** 2;
    db += (rb[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : null;
}

/** In words, for the admin page. */
export function agreementText(r: number | null): string {
  if (r === null) return "not enough ratings yet (5 or more)";
  const w = r >= 0.7 ? "strong" : r >= 0.4 ? "fair" : r >= 0.1 ? "weak" : "none";
  return `${w} (${r.toFixed(2)})`;
}
