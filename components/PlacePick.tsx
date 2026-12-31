"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CloseIcon } from "@/components/ActionIcons";
import { findAddress } from "@/lib/address";
import { useMapShell, type LL } from "@/lib/mapShell";
import { loadPlaces, searchPlaces, type Places } from "@/lib/places";
import { decodePolyline } from "@/lib/polyline";
import { parseAddress, searchNicknames, searchPublicRoads, searchRoads, splitState, statesForView, viewCenter, type RoadHit } from "@/lib/roadSearch";
import type { TripPlace } from "@/lib/tripTo";

interface Hit {
  key: string;
  /** What the row says, and beside it. */
  name: string;
  about?: string;
  /** What picking it gives; without it, the row looks up the address typed. */
  place?: TripPlace;
}

const roadHit = (r: RoadHit): Hit => {
  const where = `${r.near ? `near ${r.near}, ` : ""}${r.state}`;
  return {
    key: r.key, name: r.name, about: `Road · ${r.also ? `${r.also} ` : ""}${where}`,
    place: { label: `${r.name.replaceAll(",", "")}, ${where}`, point: r.point, road: { id: r.id, cell: r.cell } },
  };
};

/**
 * One place for a trip (plan 121), its name beside the box (plan 139): a town, a
 * road or a street address (plan 151). `near`: the trip's other end, to list the
 * roads closest to it first. `onRemove`: an X at the end of it. Towns and roads
 * are searched on the device, like the map's own search; an address is sent to
 * be looked up only on a tap.
 */
export default function PlacePick({ label, value, near, onPick, onRemove, focus, hint = "Town, road or address" }: { label: string; value: TripPlace | null; near?: LL; onPick: (p: TripPlace | null) => void; onRemove?: () => void; focus?: boolean; hint?: string }) {
  const shell = useMapShell();
  const id = useId();
  const [q, setQ] = useState(value?.label ?? "");
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [note, setNote] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const name = value?.label ?? "";
  useEffect(() => setQ(name), [name]);
  // Where to look for roads first, and the ones members added, as they are when a search starts.
  const around = useRef({ near, bounds: shell?.bounds ?? null, added: shell?.publicSpots ?? [] });
  around.current = { near, bounds: shell?.bounds ?? null, added: shell?.publicSpots ?? [] };
  // Counts searches, so an answer that comes late is dropped.
  const turn = useRef(0);

  useEffect(() => {
    const mine = ++turn.current;
    const live = () => turn.current === mine;
    if (!open || q.trim().length < 2) return setHits([]);
    setNote("Loading places...");
    const t = setTimeout(async () => {
      if (parseAddress(q)) {
        setHits([{ key: "look", name: `Look up ${q.trim()}`, about: "Address" }]);
        setActive(0);
        return;
      }
      let d: Places;
      try {
        d = await loadPlaces();
      } catch {
        if (live()) setNote("Couldn't load places. Check your connection.");
        return;
      }
      if (!live()) return;
      const { near, bounds, added } = around.current;
      const at: LL = near ?? (bounds ? viewCenter(bounds) : [-98.5, 39.8]);
      const towns = searchPlaces(d, q, 8).flatMap((h): Hit[] => (h.point ? [{ key: h.key, name: h.label, place: { label: h.label, point: h.point } }] : [])).slice(0, 4);
      setHits(towns);
      setActive(0);
      setNote("Looking for roads...");
      const { st, rest } = splitState(q, d.states);
      const { nicknames, byways } = await searchNicknames(rest, st);
      if (!live()) return;
      // In the main search's order: a town typed in full, famous roads, towns, then other roads.
      const typed = q.trim().toLowerCase();
      const full = towns.filter((h) => h.name.split(",")[0].toLowerCase() === typed || h.name.toLowerCase() === typed);
      const first = [
        ...full, ...nicknames.map(roadHit), ...towns.filter((h) => !full.includes(h)),
        ...searchPublicRoads(added, rest, d.states.find((s) => s[1] === st) ?? null, at, 3).map((s): Hit => ({
          key: `sp:${s.id}`, name: s.name, about: "Road · added by a member",
          place: { label: `${s.name.replaceAll(",", "")}, added by a member`, point: [s.lng, s.lat], line: s.line ? (decodePolyline(s.line) as LL[]) : undefined },
        })),
        ...byways.map(roadHit),
      ];
      setHits(first);
      const known = new Set([...nicknames, ...byways].map((r) => r.id));
      await searchRoads(rest, st ? [st] : statesForView(d.states, near ? null : bounds, at), at, 5, (roads, more) => {
        if (!live()) return false;
        setHits([...first, ...roads.filter((r) => !known.has(r.id)).map(roadHit)]);
        if (!more) setNote("Nothing matches here.");
        return true;
      });
    }, 150);
    return () => clearTimeout(t);
  }, [q, open]);

  // Left half typed: back to the place it was; emptied, it's cleared.
  const leave = useRef(() => {});
  leave.current = () => {
    setOpen(false);
    if (!q.trim() && value) onPick(null);
    else setQ(name);
  };
  // Left by a tap outside or by moving to another field, not just by losing the focus: an iPhone
  // takes the focus away as you tap a place, and the list has to be there for that tap (plan 150).
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current || box.current.contains(e.target as Node)) return;
      leave.current();
      input.current?.blur();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // The form as it is when an address comes back, not as it was when it was asked for.
  const pick = useRef(onPick);
  pick.current = onPick;
  function take(p: TripPlace) {
    pick.current(p);
    setQ(p.label);
    setOpen(false);
    input.current?.blur();
  }

  async function choose(h: Hit) {
    if (h.place) return take(h.place);
    const mine = ++turn.current;
    setHits([]);
    setNote("Looking it up...");
    try {
      const found = await findAddress(q);
      if (turn.current !== mine) return;
      if (found.length === 1) return take(found[0]);
      setHits(found.map((a) => ({ key: a.label, name: a.label, place: a })));
      setActive(0);
      setNote("Couldn't find that address. Add the town and state.");
    } catch {
      if (turn.current === mine) setNote("Couldn't look that up. Try again in a minute.");
    }
  }

  const show = open && q.trim().length >= 2 && q !== name;
  return (
    <div className="place-search trip-place" ref={box}>
      <label className="trip-place-label" htmlFor={id}>{label.replace(/ \d$/, "")}</label>
      <div className="place-field">
        {/* The words iOS reads as an address form stay out of the label and name (see PlaceSearch). */}
        <input ref={input} id={id} autoFocus={focus} type="text" name={`sl-trip-${label.toLowerCase().replace(" ", "-")}`} role="combobox" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
          aria-expanded={show && hits.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={show && hits[active] ? `${id}-${active}` : undefined}
          value={q} placeholder={hint}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={(e) => {
            setOpen(true);
            e.currentTarget.select();
            loadPlaces().catch(() => {});
          }}
          onClick={() => setOpen(true)}
          onBlur={(e) => {
            if (e.relatedTarget && !box.current?.contains(e.relatedTarget)) leave.current();
          }}
          onKeyDown={(e) => {
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hits.length) {
              e.preventDefault();
              setActive((a) => (a + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
            } else if (e.key === "Enter" && show && hits[active]) {
              e.preventDefault();
              choose(hits[active]);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        {onRemove && <button type="button" className="trip-drop" aria-label={`Take out ${label.toLowerCase()}`} onClick={onRemove}><CloseIcon size={16} /></button>}
      </div>
      {show && (
        <ul id={`${id}-list`} role="listbox" className="place-list" aria-label="Places and roads">
          {hits.map((h, i) => (
            <li key={h.key} id={`${id}-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(h)} onMouseEnter={() => setActive(i)}><span>{h.name}</span>{h.about && <span className="fine">{h.about}</span>}</li>
          ))}
          {!hits.length && <li className="place-none" role="status">{note}</li>}
        </ul>
      )}
    </div>
  );
}
