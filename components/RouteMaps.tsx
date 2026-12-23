import type { googleParts } from "@/lib/dayRoute";
import { directionsLinks } from "@/lib/roads";

type Part = ReturnType<typeof googleParts>[number];

/** A whole route in your own maps app (plan 84): the road page's buttons, one per app, or one per part when a route is too long for one link. */
export default function RouteMaps({ google, apple, from }: { google: Part[]; apple: Part[]; from?: string }) {
  return (
    <div className="go-apps route-apps">
      {([["Google Maps", google], ["Apple Maps", apple]] as const).flatMap(([app, parts]) =>
        parts.map((p) => (
          <a key={p.href} href={p.href} target="_blank" rel="noopener noreferrer">
            {app}
            <span className="fine">{!from ? p.label : parts.length > 1 ? `${p.label}, ${from}` : from[0].toUpperCase() + from.slice(1)}</span>
          </a>
        )),
      )}
    </div>
  );
}

/** One place in your own maps app: the same buttons, one per app. */
export function PlaceMaps({ to }: { to: [number, number] }) {
  return (
    <div className="go-apps">
      {directionsLinks(to).map((l) => <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer">{l.label}</a>)}
    </div>
  );
}
