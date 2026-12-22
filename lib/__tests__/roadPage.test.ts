import { readFileSync } from "node:fs";
import { createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import MapShell from "@/components/MapShell";
import RoadsPanel from "@/components/RoadsPanel";
import type { HomeSeed } from "../serverData";
import type { Road } from "../types";

vi.mock("next/navigation", () => ({ usePathname: () => "/road/aaaaaaaaaaaa", useRouter: () => ({ push: () => {} }) }));

const top = (JSON.parse(readFileSync("public/data/us/top.json", "utf8")) as { roads: Road[] }).roads.slice(0, 24);
const seed = { index: JSON.parse(readFileSync("public/data/us/index.json", "utf8")), top } as HomeSeed;
const road = {
  ...top[0], id: "aaaaaaaaaaaa", name: "Test Hollow Road", light: undefined, osm_way_ids: [],
  speed: { ...top[0].speed, text: "55 mph posted", note: null },
  surface: { text: "Paved", paved: true, gravel: false }, pavement: { why: null, maintained_by: null, traffic_aadt: 12345, iri: null },
  elevation: { climb_ft: null, descent_ft: null, min_ft: null, max_ft: null, profile_ft: [] },
  scenery: { forest: 0, water: 0, wetland: 0, byway: null, tags: [] }, stops: { junctions: 1, stops: 0, signals: 0 },
} as unknown as Road;

const page = (initialRoad?: Road) =>
  renderToString(createElement(MapShell, { seed } as { seed: HomeSeed; children: ReactNode },
    createElement(RoadsPanel, initialRoad ? { initialRoad, initialRoadId: initialRoad.id } : {})));

describe("a road page as the server sends it", () => {
  it("has the road, not the national list", () => {
    const html = page(road);
    expect(html).toMatch(/<h1[^>]*>Test Hollow Road<\/h1>/);
    expect(html).toContain("12,345");
    expect(html).not.toContain(top[1].name);
  });

  it("leaves the home page as it was", () => {
    expect(page()).toContain(top[1].name);
  });
});
