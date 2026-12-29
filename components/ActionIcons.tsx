/**
 * Small line icons for the road and spot page header (plan 29): drawn, so
 * they sit exactly centered (a text "×" sits low in most fonts).
 */
const base = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export function CloseIcon({ size = 18 }: { size?: number }) {
  return <svg {...base} width={size} height={size}><path d="M6 6l12 12M18 6 6 18" /></svg>;
}

export function BackIcon({ size = 20 }: { size?: number }) {
  return <svg {...base} width={size} height={size}><path d="M14.5 5.5 8 12l6.5 6.5" /></svg>;
}

export function SaveIcon({ filled = false }: { filled?: boolean }) {
  return <svg {...base} width={20} height={20} fill={filled ? "currentColor" : "none"}><path d="M6 3.5h12v17l-6-4.5-6 4.5z" /></svg>;
}

export function OfflineIcon({ kept = false }: { kept?: boolean }) {
  return (
    <svg {...base} width={20} height={20}>
      {kept ? <path d="M5 12.5 10 17.5 19 7" /> : <><path d="M12 4v11" /><path d="m7 10.5 5 5 5-5" /><path d="M5 20h14" /></>}
    </svg>
  );
}

export function ShareIcon() {
  return <svg {...base} width={20} height={20}><path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" /><path d="M6 11.5H5v9h14v-9h-1" /></svg>;
}

export function SortIcon() {
  return <svg {...base} width={18} height={18}><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4" /></svg>;
}

export function FilterIcon() {
  return <svg {...base} width={18} height={18}><path d="M4 6h16M7 12h10M10 18h4" /></svg>;
}

export function CheckIcon() {
  return <svg {...base} width={20} height={20}><path d="M5 12.5 10 17.5 19 7" /></svg>;
}

const small = { ...base, width: 14, height: 14 } as const;

export function PinIcon() {
  return <svg {...small} width={15} height={15}><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>;
}

export function LengthIcon() {
  return <svg {...small}><path d="M4 17c3-8 5 2 8-6s5 2 8-4" /></svg>;
}

/** Opens somewhere else. */
export function OutIcon() {
  return <svg {...small}><path d="M8 16 17 7M9.5 7H17v7.5" /></svg>;
}

export function NextIcon() {
  return <svg {...small}><path d="m9 5 7 7-7 7" /></svg>;
}

export function PlusIcon({ size = 16 }: { size?: number }) {
  return <svg {...small} width={size} height={size}><path d="M12 5v14M5 12h14" /></svg>;
}

/** Your location: the arrowhead of the map's button. */
export function HereIcon() {
  return <svg {...base} width={16} height={16}><path d="M12 3 19.5 20.5 12 16.2 4.5 20.5Z" /></svg>;
}

export function AwayIcon() {
  return <svg {...small}><path d="M3 11l18-8-8 18-2-8z" /></svg>;
}

/** Hold and drag to reorder. */
export function GripIcon() {
  return <svg viewBox="0 0 20 20" width={18} height={18} fill="currentColor" aria-hidden="true">{[5, 10, 15].map((y) => <g key={y}><circle cx="7.2" cy={y} r="1.5" /><circle cx="12.8" cy={y} r="1.5" /></g>)}</svg>;
}

/** The other way round. */
export function FlipIcon() {
  return <svg {...base} width={18} height={18} strokeWidth={2}><path d="m16.5 4 4 4-4 4M20.5 8H6M7.5 20l-4-4 4-4M3.5 16H18" /></svg>;
}

export function RouteIcon() {
  return <svg {...base} width={20} height={20} strokeWidth={2}><circle cx="5.5" cy="18.5" r="2.3" /><circle cx="18.5" cy="5.5" r="2.3" /><path d="M8 18.5h7.3a3.2 3.2 0 0 0 0-6.5H8.7a3.2 3.2 0 0 1 0-6.5H16" /></svg>;
}

export function RefreshIcon() {
  return <svg {...base} width={18} height={18}><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L20 9.4M20 4.5v4.9h-4.9" /></svg>;
}

export function CalendarIcon() {
  return <svg {...base} width={17} height={17}><path d="M4 9.5h16M8 3v4M16 3v4M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" /></svg>;
}

export function UpIcon() {
  return <svg {...base} width={18} height={18}><path d="m5.5 15 6.5-6.5 6.5 6.5" /></svg>;
}

export function DownIcon() {
  return <svg {...base} width={18} height={18}><path d="m5.5 9 6.5 6.5L18.5 9" /></svg>;
}

export function EditIcon() {
  return <svg {...base} width={18} height={18} strokeWidth={2}><path d="M4 20l1-4.5L16.2 4.3a1.8 1.8 0 0 1 2.5 0l1 1a1.8 1.8 0 0 1 0 2.5L8.5 19z" /><path d="m14 6.5 3.5 3.5" /></svg>;
}

export function TrashIcon({ size = 18 }: { size?: number }) {
  return <svg {...base} width={size} height={size} strokeWidth={2}><path d="M4 6.5h16M9 6.5V4h6v2.5M6 6.5 7 20h10l1-13.5M10 10.5v5.5M14 10.5v5.5" /></svg>;
}

export function MoreIcon() {
  return <svg viewBox="0 0 20 20" width={18} height={18} fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="16" cy="10" r="1.6" /></svg>;
}

/** A plate camera on its pole. */
export function WarningIcon() {
  return <svg {...base} width={20} height={20} strokeWidth={2}><path d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.2" /></svg>;
}

export function CameraIcon() {
  return <svg {...base} width={22} height={22} strokeWidth={2}><path d="M4.2 5.2 18.6 9 17 15 2.6 11.2z" /><path d="m18.2 10.6 3.3.9-.8 2.9-3.3-.9" /><path d="M8.5 12.8V17H3M3 14.5v5" /></svg>;
}
