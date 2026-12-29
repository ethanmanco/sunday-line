import type { ReactNode } from "react";
import { RouteIcon } from "@/components/ActionIcons";
import type { googleParts } from "@/lib/dayRoute";
import { directionsLinks } from "@/lib/roads";

type Part = ReturnType<typeof googleParts>[number];

/** A route's directions in one box (plan 127), like the cameras above it: what they do, then the choices and the buttons. */
export function RouteGo({ about, children }: { about: string; children: ReactNode }) {
  return (
    <section className="plan-rows route-go" aria-label="Directions">
      <div className="plan-row">
        <RouteIcon />
        <p><b>Directions</b><span className="fine">{about}</span></p>
      </div>
      {children}
    </section>
  );
}

/** A whole route in your own maps app (plan 84): the road page's buttons, one per app, or one per part when a route is too long for one link. `bare`: a box that says it's the whole route already (RouteGo). `waiting`: a new way is on its way. */
export default function RouteMaps({ google, apple, from, bare, waiting }: { google: Part[]; apple: Part[]; from?: string; bare?: boolean; waiting?: boolean }) {
  return (
    <div className={waiting ? "go-apps route-apps waiting" : "go-apps route-apps"}>
      {/* A row for each part: Google on the left, Apple on the right. */}
      {google.flatMap((g, i) => ([["Google Maps", g], ["Apple Maps", apple[i]]] as const).map(([app, p]) => (
        <a key={p.href} href={p.href} target="_blank" rel="noopener noreferrer">
          {app}
          {!(bare && google.length === 1) && <span className="fine">{!from ? p.label : google.length > 1 ? `${p.label}, ${from}` : from[0].toUpperCase() + from.slice(1)}</span>}
        </a>
      )))}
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
