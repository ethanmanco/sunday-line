import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";

/** The whole drive on the map (plan 121): a quiet white line under the scored roads, so the good parts stand out on it. */
const ID = "sl-trip";
const CASING = "sl-trip-casing";

export function showTripLine(map: MLMap, line: [number, number][] | null) {
  const data: GeoJSON.Feature = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line ?? [] } };
  const source = map.getSource(ID) as GeoJSONSource | undefined;
  if (source) source.setData(data);
  else if (line?.length) {
    map.addSource(ID, { type: "geojson", data });
    // Under every scored road and saved spot, over the base map.
    const before = ["sl-hover-glow", "sl-far", "sl-casing"].find((id) => map.getLayer(id));
    const layout = { "line-cap": "round", "line-join": "round" } as const;
    map.addLayer({ id: CASING, type: "line", source: ID, layout, paint: { "line-color": "#14181f", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 4.5, 14, 9], "line-opacity": 0.75 } }, before);
    map.addLayer({ id: ID, type: "line", source: ID, layout, paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 2.2, 14, 5], "line-opacity": 0.9 } }, before);
  }
  for (const id of [CASING, ID]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", line?.length ? "visible" : "none");
}
