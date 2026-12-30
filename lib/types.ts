export type RoadCategory = "drivers" | "gravel" | "unsure" | "other";

export interface Scores {
  overall: number;
  twisty: number;
  speed: number;
  pavement: number;
  flow: number;
  elevation: number;
  scenic: number;
  /** Not in the published squares: nothing shows it. */
  surface?: number;
  /** Not in the map's small squares. */
  quiet?: number;
  /** 0 when nobody measured or checked the pavement: it shows as not measured and leaves Overall alone (plan 14.2). */
  pavement_known?: number;
}

export interface Road {
  id: string;
  name: string;
  ref: string | null;
  near: string | null;
  state: string | null;
  status: "candidate" | "community_submitted" | "verified" | "flagged" | "retired";
  category: RoadCategory;
  excluded: string[];
  checked: string | null;
  length_m: number;
  /** The Forest Service, the park, or the map says it needs a high clearance car (plan 175). */
  clearance?: "high";
  /** Part of it is one-way: it can only be driven from `start` to `end` (plan 176). */
  one_way?: true;
  /** The share of its Overall a road with heavy traffic or constant stops keeps (plan 178); missing on the rest. */
  busy?: number;
  /** The road met at the start and at the end, by number or name; null where nothing named does (plan 177). */
  meets?: [string | null, string | null];
  /** The national park a dirt road is in. */
  park?: string;
  home_mi: number;
  scores: Scores;
  speed: { min: number | null; max: number | null; units: string; source: string; text: string; note: string | null };
  surface: { text: string; paved: boolean; gravel: boolean };
  pavement: { why: string | null; traffic_aadt: number | null };
  /** Vehicles a day, in the map's small squares, which leave out `pavement` (plan 174). Missing with no count. */
  traffic?: number;
  elevation: { climb_ft: number | null; descent_ft: number | null; min_ft: number | null; max_ft: number | null; profile_ft: number[] };
  /** Only what the road has some of: the published squares leave zeros out (plan 178). */
  scenery: {
    forest?: number; water?: number; wetland?: number; byway?: string | null; tags?: string[];
    // Scenic v2 (11.65); missing in data scored before it.
    big_water?: number; terrain?: number; overlook?: number; open?: number; rugged?: number; built?: number;
  };
  stops: { junctions: number; stops: number; signals: number };
  start: [number, number];
  end: [number, number];
  bbox: [number, number, number, number];
  line: string;
  osm_way_ids: number[];
}

export interface RegionInfo {
  slug: string;
  name: string;
  units: "imperial" | "metric";
  bbox: [number, number, number, number];
  home: [number, number];
  home_name: string;
  area: string;
  local_radius_mi: number;
}

/** Road with its decoded line, ready for the map. */
export interface LoadedRoad extends Road {
  coords: [number, number][];
}
