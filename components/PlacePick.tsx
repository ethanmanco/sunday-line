"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CloseIcon } from "@/components/ActionIcons";
import { loadPlaces, searchPlaces, type PlaceHit } from "@/lib/places";

export interface PickedPlace {
  label: string;
  point: [number, number];
}

/** One town from the place search, for a form (plan 121), its name beside the box (plan 139). `onRemove`: an X at the end of it. Searched on the device, like the map's own search. */
export default function PlacePick({ label, value, onPick, onRemove, focus }: { label: string; value: PickedPlace | null; onPick: (p: PickedPlace | null) => void; onRemove?: () => void; focus?: boolean }) {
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

  function choose(h: PlaceHit) {
    onPick({ label: h.label, point: h.point! });
    setQ(h.label);
    setOpen(false);
    input.current?.blur();
  }

  const show = open && q.trim().length >= 2 && q !== name;
  return (
    <div className="place-search trip-place" ref={box}>
      <label className="trip-place-label" htmlFor={id}>{label.replace(/ \d$/, "")}</label>
      <div className="place-field">
        {/* The words iOS reads as an address form stay out of the label and name (see PlaceSearch). */}
        <input ref={input} id={id} autoFocus={focus} type="text" name={`sl-trip-${label.toLowerCase().replace(" ", "-")}`} role="combobox" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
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
        <ul id={`${id}-list`} role="listbox" className="place-list" aria-label="Places">
          {hits.map((h, i) => (
            <li key={h.key} id={`${id}-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(h)} onMouseEnter={() => setActive(i)}>{h.label}</li>
          ))}
          {!hits.length && <li className="place-none" role="presentation">{note}</li>}
        </ul>
      )}
    </div>
  );
}
