import { HEADS_UP_COLOR, HEADS_UP_GLYPH, HEADS_UP_INK, type HeadsUpKind } from "@/lib/headsUps";

/** The same sign the map shows (lib/headsUps.ts headsUpIcon), for the popup and the form. */
export default function HeadsUpMark({ kind, size = 28 }: { kind: HeadsUpKind; size?: number }) {
  const g = HEADS_UP_GLYPH[kind];
  return (
    <svg className="hu-mark" viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
      <rect x="6.5" y="6.5" width="23" height="23" rx="5.5" transform="rotate(45 18 18)" fill={HEADS_UP_COLOR[kind]} stroke={HEADS_UP_INK} strokeWidth="1.6" />
      <path d={g.d} transform="translate(9 9) scale(0.75)" fill={g.fill ? HEADS_UP_INK : "none"} stroke={HEADS_UP_INK} strokeWidth={g.fill ? 0.8 : 2.3} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
