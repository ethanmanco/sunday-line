"use client";

import { useState } from "react";
import { getSupabase, type VehicleKind } from "@/lib/supabase";

/**
 * Right after a new profile (13.10): one quick question, so a new member's
 * profile shows a car from the start. Skipping is one tap; photos and the
 * rest of the garage come later on the profile page.
 */
export default function WhatDoYouDrive({ onDone }: { onDone: () => void }) {
  const [kind, setKind] = useState<VehicleKind>("car");
  const [year, setYear] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) return;
    const y = year.trim() ? Number(year) : null;
    if (y !== null && !(Number.isInteger(y) && y >= 1885 && y <= 2100)) {
      setError("Year should look like 2019.");
      return;
    }
    setBusy(true);
    setError(null);
    const { error } = await sb.from("vehicles").insert({ kind, year: y, make: make.trim() || null, model: model.trim(), sort: 0 });
    setBusy(false);
    if (error) setError("Couldn't save. Try again, or skip and add it later.");
    else onDone();
  }

  return (
    <form onSubmit={save} className="form rate">
      <p>Add it to your garage so people know what you bring to a drive or ride. You can add photos and more later.</p>
      <fieldset>
        <legend>Type</legend>
        <div className="seg">
          {(["car", "motorcycle"] as VehicleKind[]).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "car" ? "Car" : "Motorcycle"}</button>
          ))}
        </div>
      </fieldset>
      <div className="row three">
        <label>
          <span>Year</span>
          <input inputMode="numeric" maxLength={4} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))} placeholder="2020" />
        </label>
        <label>
          <span>Make</span>
          <input maxLength={40} value={make} onChange={(e) => setMake(e.target.value)} placeholder="Mazda" autoComplete="off" />
        </label>
        <label>
          <span>Model</span>
          <input required maxLength={60} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Miata" autoComplete="off" />
        </label>
      </div>
      <div className="row">
        <button type="submit" className="button" disabled={busy}>{busy ? "Saving..." : "Add to my garage"}</button>
        <button type="button" className="button ghost" onClick={onDone}>Skip for now</button>
      </div>
      {error && <p className="hint warn" role="alert">{error}</p>}
    </form>
  );
}
