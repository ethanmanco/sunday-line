import { cityMap, MAP_SIZE, MARK, type XY } from "@/lib/cityMap";
import type { CityPage } from "@/lib/cityPages";
import { scoreColor, scoreInk } from "@/lib/roads";
import styles from "./states.module.css";

const n1 = (v: number) => Math.round(v * 10) / 10;
const path = (pts: XY[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${n1(x)} ${n1(y)}`).join("");

/** A small drawing of where a city's roads are, made with the page: no map to load. */
export default function CityMap({ city }: { city: CityPage }) {
  const m = cityMap(city);
  const mid = MAP_SIZE / 2;
  const edge = m.rings[m.rings.length - 1].miles;
  return (
    <figure className={styles.map}>
      <svg viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`} role="img" aria-label={`Where the ${city.roads.length} roads are around ${city.name}. North is up.`}>
        {m.rings.map((r) => (
          <g key={r.miles}>
            <circle cx={mid} cy={mid} r={n1(r.r)} fill="none" stroke="var(--line)" strokeWidth="1" strokeDasharray="3 4" />
          </g>
        ))}
        {m.towns.map((t) => (
          <g key={t.name}>
            <circle cx={n1(t.at[0])} cy={n1(t.at[1])} r="2" fill="var(--faint)" />
            <text x={n1(t.at[0])} y={n1(t.at[1]) + 12} textAnchor="middle" fontSize="10" fill="var(--faint)">{t.name}</text>
          </g>
        ))}
        {m.lines.map((l) => (
          <path key={l.id} d={path(l.points)} fill="none" stroke={scoreColor(l.score)} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        ))}
        <circle cx={mid} cy={mid} r="4.5" fill="var(--text)" />
        <text x={mid} y={mid + 18} textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--text)" stroke="var(--raised)" strokeWidth="3" paintOrder="stroke">{city.name}</text>
        {[...m.marks].reverse().map((k) => (
          <g key={k.id}>
            <circle cx={n1(k.at[0])} cy={n1(k.at[1])} r={MARK} fill={scoreColor(k.score)} stroke="var(--raised)" strokeWidth="1.5" />
            <text x={n1(k.at[0])} y={n1(k.at[1]) + 3.8} textAnchor="middle" fontSize="11" fontWeight="700" fill={scoreInk(k.score)}>{k.n}</text>
          </g>
        ))}
      </svg>
      <figcaption>
        The numbers match the list below. The outer circle is {edge} miles from {city.name}
        {m.rings.length > 1 ? ", and the circles are 25 miles apart." : "."}
      </figcaption>
    </figure>
  );
}
