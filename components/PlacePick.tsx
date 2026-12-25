"use client";

import { useEffect, useId, useRef, useState } from "react";
import { loadPlaces, searchPlaces, type PlaceHit } from "@/lib/places";

export interface PickedPlace {
  label: string;
  point: [number, number];
}

/** One town from the place search, for a form (plan 121). Searched on the device, like the map's own search. */
export default function PlacePick({ label, value, onPick }: { label: string; value: PickedPlace | null; onPick: (p: PickedPlace | null) => void }) {
  const id = useId();
  const [q, setQ] = useState(value?.label ?? "");
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [note, setNote] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const name = value?.label ?? "";
  useEffect(() => setQ(name), [name]);

  useEffect(() => {
    if (!open || q.trim().length < 2) return setHits([]);
    let live = true;
    setNote("Loading places...");
    const t = setTimeout(() => {
      loadPlaces()
        .then((d) => {
          if (!live) return;
          setHits(searchPlaces(d, q, 8).filter((h) => h.point).slice(0, 5));
          setActive(0);
          setNote("Nothing matches here.");
        })
        .catch(() => live && setNote("Couldn't load places. Check your connection."));
    }, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, open]);

  function choose(h: PlaceHit) {
    onPick({ label: h.label, point: h.point! });
    setQ(h.label);
    setOpen(false);
    input.current?.blur();
  }

  const show = open && q.trim().length >= 2 && q !== name;
  return (
    <div className="place-search trip-place">
      <label className="place-field">
        <span className="trip-place-label">{label}</span>
        {/* The words iOS reads as an address form stay out of the label and name (see PlaceSearch). */}
        <input ref={input} type="text" name={`sl-trip-${label.toLowerCase()}`} role="combobox" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
          aria-expanded={show && hits.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={show && hits[active] ? `${id}-${active}` : undefined}
          value={q} placeholder="Find a place"
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={(e) => {
            setOpen(true);
            e.currentTarget.select();
            loadPlaces().catch(() => {});
          }}
          // Left half typed: back to the place it was; emptied, it's cleared.
          onBlur={() => {
            setOpen(false);
            if (!q.trim() && value) onPick(null);
            else setQ(name);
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
      </label>
      {show && (
        <ul id={`${id}-list`} role="listbox" className="place-list" aria-label="Places">
          {hits.map((h, i) => (
            <li key={h.key} id={`${id}-${i}`} role="option" aria-selected={i === active} onPointerDown={(e) => e.preventDefault()} onClick={() => choose(h)} onMouseEnter={() => setActive(i)}>{h.label}</li>
          ))}
          {!hits.length && <li className="place-none" role="presentation">{note}</li>}
        </ul>
      )}
    </div>
  );
}
