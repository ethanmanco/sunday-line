import { describe, expect, it } from "vitest";
import { describe as say, pushText, type AppNotification } from "../../supabase/functions/_shared/notificationText";
import { addedDrivers, asRoad, byState, isAddedDrivers, roadPath } from "../addedRoads";
import { applyFilters, DEFAULT_FILTERS, speedRow } from "../roads";
import type { RoadScore, Spot } from "../spots";

const road = { kind: "road", road_id: null, public_status: "approved", reviewed_at: "2026-12-23" } as Spot;
const ok = { status: "done", against: [] };

describe("driver's roads people add", () => {
  it("need the admin's yes and a score with nothing against it", () => {
    expect(isAddedDrivers(road, ok)).toBe(true);
    expect(isAddedDrivers({ ...road, reviewed_at: null }, ok)).toBe(false);
    expect(isAddedDrivers({ ...road, public_status: "pending" }, ok)).toBe(false);
    expect(isAddedDrivers({ ...road, road_id: "abcabcabcabc" }, ok)).toBe(false);
    expect(isAddedDrivers({ ...road, kind: "point" }, ok)).toBe(false);
    expect(isAddedDrivers(road, { status: "done", against: ["rough pavement"] })).toBe(false);
    expect(isAddedDrivers(road, { status: "queued", against: [] })).toBe(false);
    expect(isAddedDrivers(road, null)).toBe(false);
  });
  it("don't include scores from before the check", () => {
    expect(isAddedDrivers(road, { status: "done", against: null })).toBe(false);
    expect(addedDrivers(road, { status: "done", details: { miles: 5 } } as unknown as RoadScore)).toBe(false);
    expect(addedDrivers(road, { status: "done", details: { not_drivers: [] } } as unknown as RoadScore)).toBe(true);
  });
  it("become a road like any other", () => {
    const row = {
      ...road, id: "a4d721f4-ac5b-481a-bb05-dc3f527b2cdc", owner_id: "me", name: "Teague", description: "By the river", line: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
      owner: { username: "mango", display_name: "Mango" },
      score: { status: "done", scores: { overall: 44, twisty: 17, speed: 100 }, details: { not_drivers: [], miles: 7.1, state: "Louisiana", near: "Bossier City", speed_limit: "45 to 55 mph", speed_limit_posted_share: 0.99, profile_ft: [169, 165, 181], climb_ft: 71, descent_ft: 72, way: 9 } },
    };
    const r = asRoad(row)!;
    // The ID its ratings already use.
    expect([r.id, r.near, r.category, r.osm_way_ids]).toEqual(["a4d721f4ac5b", "Bossier City", "drivers", [9]]);
    expect(r.light).toBeUndefined();
    expect(speedRow(r)).toBe("45\u201355 mph posted");
    expect([r.elevation.min_ft, r.elevation.max_ft]).toEqual([165, 181]);
    expect(r.added).toEqual({ spot: row.id, owner: "me", by: row.owner, about: "By the river" });
    expect(roadPath(r)).toBe(`/?spot=${row.id}`);
    expect(roadPath({ id: "abcabcabcabc" })).toBe("/road/abcabcabcabc");
    const all = { ...DEFAULT_FILTERS, inView: false };
    expect(applyFilters([r], all, [0, 0], null)).toHaveLength(1);
    expect(applyFilters([r], { ...all, minMiles: 10 }, [0, 0], null)).toHaveLength(0);
    expect(applyFilters([r], { ...all, view: "gravel" }, [0, 0], null)).toHaveLength(0);
  });
  it("aren't roads without the yes, the check, or a line", () => {
    const row = { ...road, id: "a", line: "_p~iF~ps|U_ulLnnqC", score: { status: "done", scores: { overall: 44 }, details: { not_drivers: [] as string[] } } };
    expect(asRoad(row)).not.toBeNull();
    expect(asRoad({ ...row, reviewed_at: null })).toBeNull();
    expect(asRoad({ ...row, line: null })).toBeNull();
    expect(asRoad({ ...row, score: { ...row.score, details: { not_drivers: ["rough pavement"] } } })).toBeNull();
    expect(asRoad({ ...row, score: null })).toBeNull();
  });
  it("are listed by state, best first", () => {
    const row = (id: string, overall: number, against: string[] | null, state: string | null = "Louisiana") =>
      ({ id, name: id, owner: { display_name: "Mango" }, score: { scores: { overall }, against, state, limit: "45 mph", miles: "7.1" } });
    const got = byState([row("a", 40, []), row("b", 50, []), row("c", 60, ["rough pavement"]), row("d", 60, null), row("e", 60, [], null)]);
    expect(Object.keys(got)).toEqual(["Louisiana"]);
    expect(got.Louisiana.map((r) => [r.id, r.miles])).toEqual([["b", 7.1], ["a", 7.1]]);
  });
});

describe("what they're told", () => {
  const n = (kind: string, detail: object) => ({ kind, title: "River Road", spot_id: "x", detail, actor: null, group: null }) as unknown as AppNotification;
  const text = (d: object) => say(n("spot_reviewed", d), () => "").text;
  it("says the rep, and when it's a driver's road", () => {
    expect(text({ status: "approved" })).toBe("River Road is on the public map");
    expect(text({ status: "approved", points: 10, drivers: false })).toBe("River Road is on the public map. +10 rep. Thanks!");
    expect(text({ status: "approved", points: 10, drivers: true })).toBe("River Road is a driver's road now. +10 rep. Thanks!");
    expect(pushText(n("spot_reviewed", { status: "approved", points: 20, drivers: true }), () => "").body).toBe("Is a driver's road now. +20 rep. Thanks!");
  });
  it("tells the admin which kind of look it needs", () => {
    expect(say(n("admin_spot_review", { status: "approved" }), () => "").text).toBe("New road to confirm: River Road");
    expect(say(n("admin_spot_review", {}), () => "").text).toBe("Spot waiting for review: River Road");
  });
});
