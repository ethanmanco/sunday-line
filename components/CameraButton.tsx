"use client";

import { useEffect, useState } from "react";
import { CameraIcon } from "./ActionIcons";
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
        <CameraIcon />
      </button>
    </div>
  );
}
