"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { deflockLink } from "@/lib/cameras";
import { useMapShell } from "@/lib/mapShell";
import { isLightMap, MAP_STYLES, openMapLook, type MapTheme } from "@/lib/mapThemes";

/** The layers button on the map (plan 23): one tap to the Map look sheet, like Google and Apple Maps. */
export function MapLookButton() {
  return (
    <button type="button" className="locate-button map-look-button" aria-label="Map look" title="Map look" onClick={openMapLook}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
        <path d="M12 3 2.5 8 12 13l9.5-5z" />
        <path d="m2.5 12.5 9.5 5 9.5-5" />
        <path d="m2.5 17 9.5 5 9.5-5" opacity="0.55" />
      </svg>
    </button>
  );
}

type Tile = { id: MapTheme | "satellite"; label: string };
const label = (id: MapTheme) => MAP_STYLES.find((m) => m.id === id)!.label;
// Two groups (plan 24): dark maps keep the app dark (Satellite too); light maps make it light.
const DARK: Tile[] = [
  { id: "dusk", label: label("dusk") },
  { id: "satellite", label: "Satellite" },
  ...MAP_STYLES.filter((m) => !isLightMap(m.id) && m.id !== "dusk"),
];
const LIGHT: Tile[] = MAP_STYLES.filter((m) => isLightMap(m.id));

/**
 * How the map looks: a picture of each style, Satellite among them, and which
 * spots show. Changes apply as they're tapped, so the map behind shows them.
 * The style also sets the app's colors (plans 22 and 24). Kept on this device.
 */
export function MapLookSheet({ onClose }: { onClose: () => void }) {
  const shell = useMapShell();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("[aria-pressed='true']")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      back?.focus?.();
    };
  }, [onClose]);
  if (!shell) return null;
  const on = shell.satellite ? "satellite" : shell.mapStyle;
  const pick = (id: Tile["id"]) => {
    if (id === "satellite") {
      shell.setSatellite(true);
      return;
    }
    shell.setSatellite(false);
    shell.setMapStyle(id);
  };
  const l = shell.layers;
  const tile = (t: Tile) => (
    <button key={t.id} type="button" className="look-tile" aria-pressed={on === t.id} onClick={() => pick(t.id)}>
      <span className="look-pic" aria-hidden="true" style={{ backgroundImage: `url(/map-looks/${t.id}.webp)` }} />
      {t.label}
    </button>
  );

  return createPortal(
    <>
      <button type="button" className="look-scrim" aria-label="Close map look" onClick={onClose} />
      <div className="look-sheet" ref={box} role="dialog" aria-modal="true" aria-labelledby="look-title">
        <div className="look-head">
          <h2 id="look-title">Map look</h2>
          <button type="button" className="look-close" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          </button>
        </div>
        <h3 className="look-label">Dark</h3>
        <div className="look-tiles" role="group" aria-label="Dark maps">{DARK.map(tile)}</div>
        <h3 className="look-label">Light <span>the app turns light too</span></h3>
        <div className="look-tiles" role="group" aria-label="Light maps">{LIGHT.map(tile)}</div>
        <h3 className="look-label">Spots on the map</h3>
        <div className="chips" role="group" aria-label="Spots on the map">
          {shell.signedIn && (
            <button type="button" className="chip" aria-pressed={l.mine} onClick={() => shell.saveLayers({ ...l, mine: !l.mine })}>Mine</button>
          )}
          <button type="button" className="chip" aria-pressed={l.public} onClick={() => shell.saveLayers({ ...l, public: !l.public })}>Public</button>
          {shell.spotGroups.map((g) => {
            const shown = !l.hidden.includes(g.id);
            return (
              <button key={g.id} type="button" className="chip" aria-pressed={shown}
                onClick={() => shell.saveLayers({ ...l, hidden: shown ? [...l.hidden, g.id] : l.hidden.filter((x) => x !== g.id) })}>
                {g.name}
              </button>
            );
          })}
        </div>
        <h3 className="look-label">Also on the map</h3>
        <div className="chips" role="group" aria-label="Also on the map">
          <button type="button" className="chip" aria-pressed={shell.cameras} onClick={() => shell.setCameras(!shell.cameras)}>License plate cameras</button>
        </div>
        {shell.cameras && (
          <p className="fine look-cams">
            Mapped by volunteers with <a href="https://deflock.org" target="_blank" rel="noopener noreferrer">DeFlock</a> in
            OpenStreetMap, updated weekly. Zoom in to see which way each one faces.{" "}
            <a href={deflockLink(shell.bounds)} target="_blank" rel="noopener noreferrer">See this area on DeFlock</a>
          </p>
        )}
        <button type="button" className="button look-done" onClick={onClose}>Done</button>
        {/* On phones the map's own credit folds away after it has been shown (plan 25);
            OSM's guidelines then ask for the licence to stay easy to find, so it's here and on About. */}
        <p className="fine look-credit">
          Map data &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>,
          OpenMapTiles, OpenFreeMap. Hills: Mapzen. Satellite: USGS, EOX, NASA. Cameras: DeFlock.{" "}
          <Link href="/about#credits" onClick={onClose}>All credits</Link>
        </p>
      </div>
    </>,
    document.body,
  );
}
