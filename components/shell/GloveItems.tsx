import type { GloveItem } from "@/lib/eggs";

/**
 * Little drawings of what's in the glovebox (Easter egg 3, plan 36): pictures,
 * not words. Decorative only; the glovebox is hidden from screen readers.
 */
const ART: Record<GloveItem, React.ReactNode> = {
  map: (
    <>
      <path d="M5 12l13-4 12 4 13-4v28l-13 4-12-4-13 4z" fill="#efe3c4" stroke="#bfae84" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M18 8v28M30 12v28" stroke="#cdbd96" strokeWidth="1.5" />
      <path d="M9 30c5-2 6-10 12-9s6 8 11 6 5-9 8-11" fill="none" stroke="#e0567a" strokeWidth="2.2" strokeDasharray="3 2.5" strokeLinecap="round" />
      <circle cx="35" cy="29" r="3" fill="#7bbf6a" />
    </>
  ),
  fries: (
    <>
      <g fill="#f6c945">
        <rect x="14" y="7" width="4" height="22" rx="1" transform="rotate(-12 16 18)" />
        <rect x="20" y="4" width="4" height="24" rx="1" transform="rotate(-3 22 16)" />
        <rect x="26" y="5" width="4" height="23" rx="1" transform="rotate(6 28 16)" />
        <rect x="31" y="8" width="4" height="21" rx="1" transform="rotate(14 33 18)" />
      </g>
      <path d="M10 20h28l-3 23H13z" fill="#d93a2b" />
      <path d="M18 28c3 3 9 3 12 0" stroke="#fbd44c" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </>
  ),
  sunglasses: (
    <>
      <path d="M3 17h42" stroke="#d9433b" strokeWidth="3" strokeLinecap="round" />
      <path d="M5 17h16c0 8-3 13-8.5 13S5 25 5 17z" fill="#3d6f9e" stroke="#d9433b" strokeWidth="2.5" />
      <path d="M27 17h16c0 8-2.5 13-8 13S27 25 27 17z" fill="#3d6f9e" stroke="#d9433b" strokeWidth="2.5" />
      <path d="M8.5 20.5l4 0M30.5 20.5l4 0" stroke="#a9d3f2" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  gauge: (
    <>
      <path d="M33 33c5 4 9 5 11 9" fill="none" stroke="#3a3e46" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="21" cy="22" r="15" fill="#c9ced6" />
      <circle cx="21" cy="22" r="11.5" fill="#f6f6f2" />
      <path d="M12 26a9.5 9.5 0 0 1 18 0" fill="none" stroke="#2fa35a" strokeWidth="2.5" />
      <path d="M21 22l6-7" stroke="#d9433b" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="21" cy="22" r="2" fill="#3a3e46" />
    </>
  ),
  ticket: (
    <>
      <path d="M5 14h38v6a4 4 0 0 0 0 8v6H5v-6a4 4 0 0 0 0-8z" fill="#f2a33a" />
      <path d="M15 15v18" stroke="#fff3df" strokeWidth="1.5" strokeDasharray="2 2" />
      <path d="M20 20h16M20 24h11M20 28h14" stroke="#fff3df" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  coins: (
    <>
      {[[17, 27], [31, 21], [25, 33]].map(([x, y]) => (
        <g key={`${x}${y}`}>
          <circle cx={x} cy={y} r="9" fill="#c97b3d" stroke="#8f5426" strokeWidth="1.5" />
          <circle cx={x} cy={y} r="5.5" fill="none" stroke="#e0a066" strokeWidth="1.2" />
        </g>
      ))}
    </>
  ),
  pick: (
    <>
      <path d="M24 43C15 34 8 23 10 14c2-7 26-7 28 0 2 9-5 20-14 29z" fill="#8d5cf6" />
      <path d="M15 14c3-3 9-3 12-2" stroke="#c4a8ff" strokeWidth="2" fill="none" strokeLinecap="round" />
    </>
  ),
  manual: (
    <>
      <rect x="10" y="5" width="27" height="38" rx="2" fill="#2f6fb3" />
      <rect x="10" y="5" width="5" height="38" fill="#25578d" />
      <rect x="18" y="12" width="15" height="9" rx="1" fill="#e8eef6" />
      <path d="M20 15h11M20 18h7" stroke="#2f6fb3" strokeWidth="1.5" />
      <path d="M37 8v32" stroke="#e8eef6" strokeWidth="2" />
    </>
  ),
  tree: (
    <>
      <path d="M24 2v8" stroke="#d9d9d9" strokeWidth="1.5" />
      <path d="M24 8l8 10h-4l7 9h-5l7 10H11l7-10h-5l7-9h-4z" fill="#2fa35a" />
      <rect x="21.5" y="37" width="5" height="7" fill="#2fa35a" />
    </>
  ),
  cassette: (
    <>
      <rect x="4" y="11" width="40" height="27" rx="3" fill="#2a2d33" stroke="#5b616b" strokeWidth="1.5" />
      <rect x="9" y="15" width="30" height="12" rx="2" fill="#f2a33a" />
      <circle cx="17" cy="21" r="3.5" fill="#2a2d33" />
      <circle cx="31" cy="21" r="3.5" fill="#2a2d33" />
      <path d="M13 38l3-6h16l3 6" fill="#3a3e46" />
    </>
  ),
  keys: (
    <>
      <circle cx="14" cy="14" r="8" fill="none" stroke="#c9ced6" strokeWidth="2.5" />
      <circle cx="22" cy="22" r="5.5" fill="#e3b341" />
      <circle cx="22" cy="22" r="1.8" fill="#8a6a1c" />
      <path d="M25 25l14 14M33 33l3.5-3.5M37 37l3.5-3.5" stroke="#e3b341" strokeWidth="3.2" strokeLinecap="round" />
    </>
  ),
};

export default function GloveItems({ items }: { items: readonly GloveItem[] | null }) {
  if (!items) return null;
  return (
    <span className="glovebox-items">
      {items.map((k) => (
        <svg key={k} viewBox="0 0 48 48" width="52" height="52">{ART[k]}</svg>
      ))}
    </span>
  );
}
