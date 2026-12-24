// The nickname on a road's own page (plan 113). lib/roadNicks.json is made by
// `python -m pipeline nicknames` from pipeline/nicknames.json; don't edit it.

import nicks from "./roadNicks.json";

const TITLE = nicks.title as Record<string, string>;
const PART = nicks.part as Record<string, string>;

type Named = { id: string; name: string; ref: string | null; near: string | null };

/**
 * What a road's page is headed with, and the small line under it, in the same
 * space as before. A road with a nickname is headed with it, and the line
 * starts with what the signs say ("AR 123"). A name for several roads
 * ("Twisted Sisters") only goes on the line.
 */
export function roadHeading(r: Named): { title: string; also: string | null } {
  const nick = TITLE[r.id];
  if (nick) return { title: nick, also: r.ref ?? r.name };
  return { title: r.name, also: PART[r.id] ?? null };
}

/** For links and share cards: "Arkansas Dragon (AR 123) near Bass". */
export function fullTitle(r: Named): string {
  const nick = TITLE[r.id];
  return `${nick ? `${nick} (${r.ref ?? r.name})` : r.name}${r.near ? ` near ${r.near}` : ""}`;
}
