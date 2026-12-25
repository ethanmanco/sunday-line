import { describe, expect, it } from "vitest";
import { describe as say, pushText, type AppNotification } from "../../supabase/functions/_shared/notificationText";
import { addedDrivers, byState, isAddedDrivers, publicSpots } from "../addedRoads";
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
  it("are marked on the public map's spots", () => {
    expect(publicSpots([{ ...road, id: "a", score: ok }, { ...road, id: "b", score: null }]).map((s) => [s.id, s.drivers])).toEqual([["a", true], ["b", false]]);
    expect(publicSpots(null)).toEqual([]);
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
