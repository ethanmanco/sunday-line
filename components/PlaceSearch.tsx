"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BackIcon, RouteIcon } from "./ActionIcons";
import { useMapShell } from "@/lib/mapShell";
import { findAddress } from "@/lib/address";
import { addressPlace, loadPlaces, searchPlaces, type PlaceHit, type Places } from "@/lib/places";
import { loadCell } from "@/lib/roadData";
import { haversineMi, milesText } from "@/lib/roads";
import { searchEgg } from "@/lib/eggs";
import { tripTo, type TripPlace } from "@/lib/tripTo";
import { parseAddress, readAddress, searchNicknames, searchPublicRoads, searchRoads, splitState, statesForView, viewCenter, type RoadHit } from "@/lib/roadSearch";

type Hit = ({ kind: "place" } & PlaceHit) | ({ kind: "road"; onIt?: boolean } & RoadHit)
  /** A road someone added, approved for the public map (plan 129). */
  | { kind: "added"; key: string; id: string; name: string; dist: number }
  /** The address typed, looked up only when this is picked (plan 170). */
  | { kind: "look"; key: string; text: string }
  /** Good roads on the way there (plan 148); null before a town is typed. */
  | { kind: "trip"; key: string; to: TripPlace | null };

const LOOKING = "Looking it up...";

/**
 * Find a town, state, or road and move the map there (11.32, 11.79). A town
 * also becomes where distances are measured from; a road opens. Towns come
 * first ("dallas" is Dallas, TX before Dallas Road); roads are searched in the
 * states in view first, then outward across the country until there are enough,
 * or in the one typed. A street address ("1234 Moon Lake Rd,
 * Bossier City, LA") can be looked up, and the road it's on is listed when we
 * have that road (plan 170). Searches files in the browser; what's typed never
 * leaves the device, except an address someone picks to look up.
 * `trips`: also the way to the trip page, on phones (plans 148, 159).
 */
export default function PlaceSearch({ trips = false }: { trips?: boolean }) {
  const shell = useMapShell();
  const router = useRouter();
  const id = useId();
  const [q, setQ] = useState("");
  // Easter egg 4 (plan 28): a few phrases get an answer, once each, after typing stops.
  const egged = useRef("");
  useEffect(() => {
    const egg = searchEgg(q);
    if (!egg || egged.current === q) return;
    const t = window.setTimeout(() => {
      egged.current = q;
      window.dispatchEvent(new CustomEvent("sl-egg", { detail: egg }));
    }, 500);
    return () => window.clearTimeout(t);
  }, [q]);
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState(false);
  const [roadFailed, setRoadFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [looking, setLooking] = useState(false);
  // How the address lookup is going, and a count so an answer that comes late is dropped.
  const [lookNote, setLookNote] = useState("");
  const asked = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // The road picked last, to open only that one, and only if nothing else was opened meanwhile.
  const picked = useRef<string | null>(null);
  const place = shell?.placeName ?? null;
  const view = useRef(shell?.bounds ?? null);
  view.current = shell?.bounds ?? null;
  // Search again when the map moves a fair bit (a quarter degree), so zooming
  // out or panning brings nearer roads up without retyping.
  const viewKey = shell?.bounds ? shell.bounds.map((v) => Math.round(v * 4)).join(",") : "";
  const origin = useRef(shell?.origin ?? ([-98.5, 39.8] as [number, number]));
  origin.current = shell?.origin ?? origin.current;
  const added = useRef(shell?.publicSpots ?? []);
  added.current = shell?.publicSpots ?? [];

  useEffect(() => {
    asked.current++;
    setLookNote("");
  }, [q]);

  useEffect(() => {
    let live = true;
    if (q.trim().length < 2) {
      setHits([]);
      setLooking(false);
      return;
    }
    const t = setTimeout(async () => {
      let d: Places;
      try {
        d = await loadPlaces();
      } catch {
        if (live) setFailed(true);
        return;
      }
      if (!live) return;
      setFailed(false);
      setReady(true);
      const at = view.current ? viewCenter(view.current) : origin.current;
      const addr = readAddress(q, d);
      if (addr) {
        // A street address: looking it up (once it says where), the road it's on, then the town.
        const towns = addr.town ? searchPlaces(d, addr.st ? `${addr.town}, ${addr.st}` : addr.town, 3) : [];
        const town = towns.find((h) => h.point);
        const st = addr.st ?? (town ? town.label.slice(-2) : null);
        const near = town?.point ?? at;
        const states = st ? [st] : statesForView(d.states, view.current, near);
        const placeHits: Hit[] = towns.map((h) => ({ kind: "place", ...h }));
        const first: Hit[] = addr.where ? [{ kind: "look", key: "look", text: q.trim() }] : [];
        setHits([...first, ...placeHits]);
        setActive(0);
        setLooking(true);
        // A few roads really start with a number ("33 Mile Loop Road"): those near here lead.
        if (!addr.town) {
          await searchRoads(`${addr.number} ${addr.street}`, states.slice(0, 4), near, 3, (roads) => {
            if (live) first.unshift(...roads.filter((r) => r.name.split(" ")[0] === addr.number).map((r): Hit => ({ kind: "road", ...r })));
            return false;
          });
          if (!live) return;
        }
        const known = new Set(first.map((h) => h.key));
        await searchRoads(addr.street, states, near, 3, (roads, more) => {
          if (!live) return false;
          const onIt = roads.filter((r) => !known.has(r.key) && (!town?.point || haversineMi(town.point, r.point) <= 25))
            .sort((a, b) => Number(b.name.startsWith(`${addr.number} `)) - Number(a.name.startsWith(`${addr.number} `)));
          setHits([...first, ...onIt.map((r, i): Hit => ({ kind: "road", ...r, onIt: !!town?.point && i === 0 })), ...placeHits]);
          setLooking(more);
          return true;
        });
        return;
      }
      // Towns first, as before; then roads. A famous road's nickname comes before both (13.5).
      let placeHits: Hit[] = searchPlaces(d, q, 4).map((h) => ({ kind: "place", ...h }));
      setHits(placeHits);
      setActive(0);
      const { st, rest } = splitState(q, d.states);
      setLooking(true);
      const { nicknames: nicks, byways } = await searchNicknames(rest, st);
      if (!live) return;
      const known = new Set([...nicks, ...byways].map((r) => r.id));
      // A place typed in full still leads: "arkansas" is the state before the Arkansas Dragon.
      const typed = q.trim().toLowerCase();
      const full = placeHits.filter((h) => h.kind === "place" && h.label.split(",")[0].toLowerCase() === typed);
      placeHits = [...full, ...nicks.map((r): Hit => ({ kind: "road", ...r })), ...placeHits.filter((h) => !full.includes(h)),
        ...searchPublicRoads(added.current, rest, d.states.find((s) => s[1] === st) ?? null, at, 3).map((s): Hit => ({ kind: "added", key: `sp:${s.id}`, id: s.id, name: s.name, dist: haversineMi(at, [s.lng, s.lat]) })),
        ...byways.map((r): Hit => ({ kind: "road", ...r }))];
      setHits(placeHits);
      await searchRoads(rest, st ? [st] : statesForView(d.states, view.current, at), at, 5, (roads, more) => {
        if (!live) return false;
        setHits([...placeHits, ...roads.filter((r) => !known.has(r.id)).map((r): Hit => ({ kind: "road", ...r }))]);
        setLooking(more);
        return true;
      });
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, viewKey]);

  // The note about a road that didn't open goes away on its own.
  useEffect(() => {
    if (!roadFailed) return;
    const t = setTimeout(() => setRoadFailed(false), 6000);
    return () => clearTimeout(t);
  }, [roadFailed]);

  // Close the list on a tap outside.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current || box.current.contains(e.target as Node)) return;
      setOpen(false);
      input.current?.blur(); // the keyboard goes too, and the next tap on the search opens it again
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // Before anything is typed, the way to the trip page; then a line for it under a town that leads the list.
  const typed = q.trim().length >= 2;
  const rows = useMemo((): Hit[] => {
    if (!typed) return trips ? [{ kind: "trip", key: "trip", to: null }] : [];
    const top = hits[0];
    if (!trips || top?.kind !== "place" || !top.point || parseAddress(q)) return hits;
    return [top, { kind: "trip", key: "trip", to: { label: top.label, point: top.point } }, ...hits.slice(1)];
  }, [trips, typed, hits, q]);

  if (!shell) return null;

  function done() {
    asked.current++;
    setLookNote("");
    setQ("");
    setHits([]);
    setOpen(false);
    input.current?.blur();
  }

  async function lookUp(text: string) {
    if (lookNote === LOOKING) return;
    const mine = ++asked.current;
    setLookNote(LOOKING);
    try {
      const found = (await findAddress(text)).map((a): Hit => ({ kind: "place", ...addressPlace(a.label, a.point) }));
      if (asked.current !== mine) return;
      if (found.length === 1) return choose(found[0]);
      setLookNote(found.length ? "" : "Couldn't find that address. Check the town and state.");
      if (found.length) {
        setHits(found);
        setActive(0);
      }
    } catch {
      if (asked.current === mine) setLookNote("Couldn't look that up. Try again in a minute.");
    }
  }

  function choose(h: Hit) {
    if (h.kind === "look") {
      void lookUp(h.text);
      return;
    }
    if (h.kind === "trip") {
      picked.current = null;
      tripTo(h.to);
      done();
      router.push("/trip");
      return;
    }
    if (h.kind === "place") {
      picked.current = null;
      shell!.goToPlace({ name: h.label, point: h.point, bbox: h.bbox });
      done();
      return;
    }
    done();
    if (h.kind === "added") {
      picked.current = null;
      shell!.focusSpot(h.id);
      return;
    }
    picked.current = h.id;
    const at = window.location.href;
    const stillWanted = () => picked.current === h.id && window.location.href === at;
    // Its square has the full road (with members' checks applied); open it.
    loadCell(h.cell)
      .then((roads) => {
        if (!stillWanted()) return;
        const r = roads.find((x) => x.id === h.id);
        if (r) shell!.addRoad(r);
        else setRoadFailed(true);
      })
      .catch(() => stillWanted() && setRoadFailed(true));
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && rows.length) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % rows.length);
    } else if (e.key === "ArrowUp" && rows.length) {
      e.preventDefault();
      setActive((a) => (a - 1 + rows.length) % rows.length);
    } else if (e.key === "Enter" && typed && rows[active]) {
      e.preventDefault();
      choose(rows[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  const showList = open && (typed || rows.length > 0);
  return (
    <div className="place-search" ref={box} data-open={open || undefined}>
      {/* On a phone the open search takes the whole row (plan 149); this is the way back out. */}
      {open && <button type="button" className="search-back" aria-label="Close the search" onClick={done}><BackIcon size={22} /></button>}
      <label className="place-field">
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <path d="M15.5 15.5 20 20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        {/* No "town", "city", "state", "street" or "address" in the label,
            placeholder or name: iOS reads those as an address form and offers
            to fill in your contact card, whatever autocomplete says. */}
        <span className="visually-hidden">Find a place or road</span>
        <input
          ref={input}
          type="search"
          name="sl-find"
          autoCorrect="off"
          spellCheck={false}
          role="combobox"
          aria-expanded={showList && rows.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={showList && rows[active] ? `${id}-${active}` : undefined}
          autoComplete="off"
          enterKeyHint="search"
          value={q}
          placeholder={place ?? "Find a place or road"}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setRoadFailed(false);
          }}
          onFocus={() => {
            setOpen(true);
            setRoadFailed(false);
            loadPlaces().catch(() => setFailed(true));
            // After a search the town shows in the bar, but only as the placeholder (plan 60):
            // put it in as text, selected, so Search finds it again and typing replaces it.
            if (place && !q) {
              setQ(place);
              requestAnimationFrame(() => input.current?.select());
            }
          }}
          // Left without searching: back to the town shown as the placeholder, with its X.
          onBlur={() => setQ((cur) => (place && cur === place ? "" : cur))}
          onClick={() => setOpen(true)}
          onKeyDown={onKey}
        />
      </label>
      {place && !q && (
        <button type="button" className="place-clear" aria-label={`Stop measuring from ${place}`} title="Measure from the map center" onClick={shell.clearMyLocation}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
        </button>
      )}
      {showList && (
        <ul id={`${id}-list`} role="listbox" className="place-list" aria-label="Places and roads">
          {rows.map((h, i) => (
            <li key={h.key} id={`${id}-${i}`} role="option" aria-selected={typed && i === active} className={h.kind === "trip" ? "place-trip" : undefined}
              onPointerDown={(e) => e.preventDefault()} onClick={() => choose(h)} onMouseEnter={() => setActive(i)}>
              {h.kind === "trip" ? (
                <>
                  <RouteIcon />
                  <span>{h.to ? `Good roads on the way to ${h.to.label}` : "Going somewhere?"}</span>
                  {!h.to && <span className="fine">Good roads on the way</span>}
                </>
              ) : h.kind === "look" ? (
                <>
                  <span>{`Find ${h.text}`}</span>
                  <span className="fine" role="status">{lookNote || "Address"}</span>
                </>
              ) : h.kind === "place" ? (
                <>
                  <span>{h.label}</span>
                  {h.detail && <span className="fine">{h.detail}</span>}
                </>
              ) : h.kind === "added" ? (
                <>
                  <span>{h.name}</span>
                  <span className="fine">Road · added by a member · {milesText(h.dist)} away</span>
                </>
              ) : (
                <>
                  <span>{h.name}</span>
                  <span className="fine">
                    {h.onIt ? "The road at this address · " : "Road · "}
                    {h.also ? `${h.also} ` : ""}{h.near ? `near ${h.near}, ` : ""}{h.state}
                  </span>
                </>
              )}
            </li>
          ))}
          {typed && hits.length === 0 && (
            <li className="place-none" role="presentation">
              {failed ? "Couldn't load places. Check your connection." : !ready ? "Loading places..." : looking ? "Looking for roads..." : parseAddress(q) ? "Add the town and state to find an address." : "Nothing matches here."}
            </li>
          )}
        </ul>
      )}
      {roadFailed && !showList && (
        <ul className="place-list" role="alert">
          <li className="place-none">Couldn&apos;t open that road. Check your connection and try again.</li>
        </ul>
      )}
    </div>
  );
}
