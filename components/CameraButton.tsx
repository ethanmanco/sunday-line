"use client";

import { useEffect, useState } from "react";
import { tellToZoomOnce } from "@/lib/cameras";
import { useMapShell } from "@/lib/mapShell";

/**
 * License plate cameras, one tap from the map (plan 73). They only draw from
 * the zoom of a metro area on, so turning them on further out says to zoom in, the first time.
 */
export default function CameraButton({ farOut }: { farOut: boolean }) {
  const shell = useMapShell();
  const [tip, setTip] = useState(false);
  useEffect(() => {
    if (!tip) return;
    const t = setTimeout(() => setTip(false), 6000);
    return () => clearTimeout(t);
  }, [tip]);
  if (!shell) return null;
  const on = shell.cameras;
  return (
    <div className="camera-control">
      {on && tip && farOut && <span className="camera-tip" role="status">Zoom in to see the cameras</span>}
      <button type="button" className="locate-button camera-button" aria-pressed={on} aria-label="License plate cameras"
        title={on ? "Hide license plate cameras" : "Show license plate cameras"}
        onClick={() => { shell.setCameras(!on); setTip(!on && farOut && tellToZoomOnce()); }}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.2 5.2 18.6 9 17 15 2.6 11.2z" />
          <path d="m18.2 10.6 3.3.9-.8 2.9-3.3-.9" />
          <path d="M8.5 12.8V17H3M3 14.5v5" />
        </svg>
      </button>
    </div>
  );
}
