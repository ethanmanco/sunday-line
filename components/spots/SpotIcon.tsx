import { MARK_GLYPH, markKind } from "@/lib/spotMark";
import type { Spot } from "@/lib/spots";

/** A spot's mark in lists and on its page, the same one the map shows (plan 116). */
export default function SpotIcon({ spot, colors, className = "" }: { spot: Pick<Spot, "kind" | "category">; colors: string[]; className?: string }) {
  const glyph = MARK_GLYPH[markKind(spot)];
  const n = colors.length;
  const gap = n > 1 ? 0.05 : 0;
  return (
    <svg className={`spot-icon ${className}`} viewBox="0 0 30 30" aria-hidden="true">
      <circle className="disc" cx="15" cy="15" r="14.5" />
      {colors.map((c, i) => (
        <circle key={c} className="ring" cx="15" cy="15" r="13.6" pathLength={1} style={{ "--c": c } as React.CSSProperties}
          strokeDasharray={n > 1 ? `${1 / n - gap} ${1 - 1 / n + gap}` : undefined} transform={`rotate(${-90 + 360 * (i / n + gap / 2)} 15 15)`} />
      ))}
      <g transform="translate(7.5 7.5) scale(0.625)">
        {glyph.fill && <path className="solid" d={glyph.fill} />}
        {glyph.d && <path className="line" d={glyph.d} strokeWidth={glyph.width ?? 2.2} />}
      </g>
    </svg>
  );
}
