import { describe, expect, it } from "vitest";
import { decodePolyline } from "../polyline";
import { applyFilters, DEFAULT_FILTERS, endNames, haversineMi, inView, scoreColor } from "../roads";
import type { Road } from "../types";

function road(over: Partial<Road>): Road {
  return {
    id: "x", name: "Test Road", ref: null, near: null, state: null, status: "candidate", category: "drivers",
    excluded: [], checked: null, length_m: 5000, home_mi: 10,
    scores: { overall: 60, twisty: 60, speed: 60, pavement: 60, flow: 60, elevation: 60, scenic: 60, surface: 100, quiet: 100 },
    speed: { min: 55, max: 55, units: "mph", source: "posted", text: "55 mph posted", note: null },
    surface: { text: "paved (tagged)", paved: true, gravel: false },
    pavement: { why: "state highway", maintained_by: "state", traffic_aadt: null, iri: null },
    elevation: { climb_ft: 100, descent_ft: 100, min_ft: 200, max_ft: 300, profile_ft: [] },
    scenery: { forest: 0, water: 0, wetland: 0, byway: null, tags: [] },
    stops: { junctions: 0, stops: 0, signals: 0 },
    start: [-93.8, 32.5], end: [-93.7, 32.5], bbox: [-93.8, 32.5, -93.7, 32.5], line: "", osm_way_ids: [],
    ...over,
  };
}

describe("polyline", () => {
  it("decodes Google's reference example", () => {
    const pts = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    expect(pts).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
  });
});

describe("filters", () => {
  const home: [number, number] = [-93.75, 32.51];
  const base = road({}).scores;
  const a = road({ id: "a", scores: { ...base, overall: 70, twisty: 50 } });
  const b = road({ id: "b", scores: { ...base, overall: 60, twisty: 80 } });
  const g = road({ id: "g", category: "gravel", surface: { text: "gravel", paved: false, gravel: true } });
  const hood = road({ id: "h", category: "other", excluded: ["runs through a neighborhood"] });
  const far = road({ id: "f", start: [-95.5, 33.9], end: [-95.4, 33.9], bbox: [-95.5, 33.9, -95.4, 33.9] });

  it("puts roads that look like gravel from the air last on Bounties, only there", () => {
    const check = { category: "unsure" as const, excluded: ["county road: pavement not confirmed (needs a check)"] };
    const top = road({ id: "top", ...check, scores: { ...base, overall: 90 } });
    const low = road({ id: "low", ...check, scores: { ...base, overall: 55 } });
    const photo = road({ ...top, id: "photo", excluded: ["looks like gravel in aerial photos (needs a check)", ...check.excluded] });
    const bounties = { ...DEFAULT_FILTERS, view: "bounties" as const };
    expect(applyFilters([photo, low, top], bounties, home, null).map((r) => r.id)).toEqual(["top", "low", "photo"]);
    expect(applyFilters([photo, low, top], { ...DEFAULT_FILTERS, view: "all" }, home, null).map((r) => r.id)).toEqual(["photo", "top", "low"]);
  });

  it("puts back roads with no surface on the map last on Bounties too (plan 20)", () => {
    const check = { category: "unsure" as const, excluded: ["county road: pavement not confirmed (needs a check)"] };
    const top = road({ id: "top", ...check, scores: { ...base, overall: 90 } });
    const low = road({ id: "low", ...check, scores: { ...base, overall: 55 } });
    const back = road({ ...top, id: "back", excluded: ["no surface on the map, and most roads like it are gravel (needs a check)"] });
    const bounties = { ...DEFAULT_FILTERS, view: "bounties" as const };
    expect(applyFilters([back, low, top], bounties, home, null).map((r) => r.id)).toEqual(["top", "low", "back"]);
  });

  it("puts roads under 3 km after the longer ones, except by distance or length (plan 76)", () => {
    const mile = road({ id: "mile", length_m: 1700, scores: { ...base, overall: 90 }, start: home });
    const ids = (sort: "overall" | "distance" | "length") => applyFilters([mile, b, a], { ...DEFAULT_FILTERS, sort }, home, null).map((r) => r.id);
    expect(ids("overall")).toEqual(["a", "b", "mile"]);
    expect(ids("distance")[0]).toBe("mile");
    expect(ids("length").at(-1)).toBe("mile");
  });

  it("keeps gravel off the Driver's roads view", () => {
    const out = applyFilters([a, b, g], DEFAULT_FILTERS, home, null);
    expect(out.map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("sorts by the chosen score", () => {
    const out = applyFilters([a, b], { ...DEFAULT_FILTERS, sort: "twisty" }, home, null);
    expect(out[0].id).toBe("b");
  });

  it("leaves neighborhoods out of Scenic but keeps them in All", () => {
    expect(inView(hood, "scenic")).toBe(false);
    expect(inView(road({ id: "dull", category: "other", excluded: [], scores: { ...road({}).scores, scenic: 49 } }), "scenic")).toBe(false);
    expect(inView(road({ id: "pretty", category: "other", excluded: [], scores: { ...road({}).scores, scenic: 50 } }), "scenic")).toBe(true);
    expect(inView(hood, "all")).toBe(true);
  });

  it("filters by distance in miles", () => {
    const out = applyFilters([a, far], { ...DEFAULT_FILTERS, maxMiles: 50 }, home, null);
    expect(out.map((r) => r.id)).toEqual(["a"]);
    expect(haversineMi(home, far.start)).toBeGreaterThan(100);
  });

  it("keeps only roads in the map view when asked", () => {
    const out = applyFilters([a, far], DEFAULT_FILTERS, home, [-94, 32, -93, 33]);
    expect(out.map((r) => r.id)).toEqual(["a"]);
  });
});

describe("labels", () => {
  it("names the ends of an east-west road", () => {
    expect(endNames(road({}))).toEqual(["west end", "east end"]);
  });
  it("colors low and high scores differently", () => {
    expect(scoreColor(30)).not.toEqual(scoreColor(85));
  });
});

describe("unknown pavement (plan 14.2, 14.3)", () => {
  const ow = { combine: "geometric", twisty: 0.28, speed: 0.28, pavement: 0.16, flow: 0.12, elevation: 0.1, quiet: 0.04, scenic: 0.02 };
  it("shows not measured and sorts it after measured roads", async () => {
    const { pavementText } = await import("../roads");
    const unknown = road({ id: "u", scores: { ...road({}).scores, pavement: 90, pavement_known: 0 } });
    const known = road({ id: "k", scores: { ...road({}).scores, pavement: 40 } });
    expect(pavementText(unknown.scores)).toBe("not measured");
    expect(pavementText(known.scores)).toBe("40");
    expect(applyFilters([unknown, known], { ...DEFAULT_FILTERS, sort: "pavement", inView: false }, [0, 0], null).map((r) => r.id)).toEqual(["k", "u"]);
  });
  it("an accepted paved check sets 70 and moves Overall; rough sets 15", async () => {
    const { withChecks } = await import("../roadData");
    const r = road({ category: "unsure", excluded: ["x (needs a check)"], scores: { ...road({}).scores, overall: 50, pavement: 34, pavement_known: 0 } });
    const paved = withChecks(r, ["paved"], ow);
    expect(paved.category).toBe("drivers");
    expect(paved.scores).toMatchObject({ pavement: 70, pavement_known: 1, overall: 53 }); // (50 * 0.84 + 0.16 * 70)
    expect(paved.pavement.why).toBe("paved, checked by people");
    expect(withChecks(r, ["paved"], null).scores).toEqual(r.scores);
    const measured = road({ scores: { ...road({}).scores, overall: 60, pavement: 40 } });
    expect(withChecks(measured, ["paved"], ow).scores.pavement).toBe(40); // a measurement stays
    expect(withChecks(measured, ["rough"], ow).scores).toMatchObject({ pavement: 15, overall: 56 }); // 60 - 0.16 * (40 - 15)
  });
  it("a check lands on the same Overall whether the data counted unmeasured pavement or not (plan 75)", async () => {
    const { withChecks } = await import("../roadData");
    const now = { ...ow, unmeasured_pavement: [55] };
    const at = (overall: number, w: Record<string, number | string | number[]>, kind: "paved" | "rough") =>
      withChecks(road({ scores: { ...road({}).scores, overall, pavement: 77, pavement_known: 0 } }), [kind], w).scores.overall;
    for (const kind of ["paved", "rough"] as const) {
      expect(Math.abs(at(86, now, kind) - at(92, ow, kind))).toBeLessThanOrEqual(1); // 92 left out is 86 counted
      expect(at(45, now, kind)).toBe(at(45, ow, kind)); // under 55 nothing was counted
    }
  });
});

describe("stretch scores match the pipeline (plan 14.5, 14.6)", () => {
  it("whole road: same Twisty and Speed as pipeline/drive.py", async () => {
    const { stretchScores } = await import("../stretch");
    const fx = (await import("./fixtures/drive_v5.json")).default;
    const r = { ...road({}), bins: fx.bins } as unknown as Parameters<typeof stretchScores>[0];
    const s = stretchScores(r, fx.model as never, 0, 1)!;
    expect(Math.abs(s.twisty - fx.twisty)).toBeLessThanOrEqual(1);
    expect(Math.abs(s.speed - fx.speed)).toBeLessThanOrEqual(1);
  });
});

describe("Overall doesn't sink a very twisty road for its low limit (plan 14.9)", () => {
  it("counts Speed as at least 2 x (Twisty - 50), like pipeline/build.py", async () => {
    const { stretchScores } = await import("../stretch");
    const fx = (await import("./fixtures/drive_v5.json")).default;
    const r = { ...road({}), bins: fx.bins } as unknown as Parameters<typeof stretchScores>[0];
    const model = { ...fx.model, overall: { combine: "geometric", twisty: 0.5, speed: 0.5, speed_floor: [50, 2] } };
    const s = stretchScores(r, model as never, 0, 1)!;
    const counted = Math.max(s.speed, 2 * (s.twisty - 50));
    expect(Math.abs(s.overall - Math.sqrt(s.twisty * counted))).toBeLessThanOrEqual(1);
    expect(counted).toBeGreaterThan(s.speed);
  });
  it("counts unmeasured pavement as 55 only where that lowers a stretch (plan 75)", async () => {
    const { stretchScores } = await import("../stretch");
    const fx = (await import("./fixtures/drive_v5.json")).default;
    const overall = { combine: "geometric", twisty: 0.42, speed: 0.42, pavement: 0.16, speed_floor: [50, 2] };
    const r = { ...road({}), bins: fx.bins, scores: { ...road({}).scores, pavement_known: 0 } } as unknown as Parameters<typeof stretchScores>[0];
    const run = (at?: number) => stretchScores(r, { ...fx.model, overall: at === undefined ? overall : { ...overall, unmeasured_pavement: [at] } } as never, 0, 1)!.overall;
    const left = run();
    expect(run(left - 30)).toBeLessThan(left);
    expect(Math.abs(run(left - 30) - (left * 0.84 + (left - 30) * 0.16))).toBeLessThanOrEqual(1);
    expect(run(left + 10)).toBe(left);
  });
});
