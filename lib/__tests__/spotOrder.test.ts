import { describe, expect, it } from "vitest";
import type { ListItem } from "../mapShell";
import { searchPublicRoads } from "../roadSearch";
import { mixSpots, spotScores } from "../spotOrder";
import type { RoadScore, Spot } from "../spots";
import type { LoadedRoad, Scores } from "../types";

const scores = (overall: number, more: Partial<Scores> = {}) => ({ overall, twisty: overall, speed: 50, flow: 50, pavement: 60, scenic: 10, elevation: 10, ...more }) as Scores;
const road = (id: string, overall: number, more: Partial<Scores> = {}): ListItem =>
  ({ kind: "road", road: { id, length_m: 5000, scores: scores(overall, more) } as LoadedRoad, distance: 9 });
type SpotItem = Extract<ListItem, { kind: "spot" }>;
const spot = (id: string, distance = 1, more: Partial<Spot> = {}): SpotItem =>
  ({ kind: "spot", spot: { id, name: id, kind: "road", line: "_p~iF~ps|U_ulLnnqC", lat: 32.5, lng: -93.7, ...more } as Spot, distance });
const ids = (l: ListItem[]) => l.map((x) => (x.kind === "road" ? x.road.id : x.spot.id)).join(" ");
const by = (m: Record<string, Scores>) => (s: Spot) => m[s.id] ?? null;

describe("roads people added, in the list", () => {
  const roads = [road("a", 59), road("b", 48), road("c", 40), road("d", 36)];

  it("sit among the scored roads by score, after a tie, with the unscored and places last", () => {
    const got = mixSpots(roads, [spot("place", 1, { kind: "point", line: null }), spot("new"), spot("fant"), spot("top")], { sort: "overall", view: "drivers" }, by({ fant: scores(40), top: scores(70) }));
    expect(ids(got)).toBe("top a b c fant d place new");
  });

  it("follow the chosen order", () => {
    const got = mixSpots([road("a", 59, { twisty: 60 }), road("b", 48, { twisty: 20 })], [spot("s")], { sort: "twisty", view: "drivers" }, by({ s: scores(90, { twisty: 30 }) }));
    expect(ids(got)).toBe("a s b");
    expect(ids(mixSpots(roads, [spot("s", 3)], { sort: "distance", view: "drivers" }, by({})))).toBe("s a b c d");
    // Longer than all of them.
    expect(ids(mixSpots(roads, [spot("s")], { sort: "length", view: "drivers" }, by({ s: scores(1) })))).toBe("s a b c d");
  });

  it("go by their own traffic count, or after the counted roads without one", () => {
    const quiet = { ...road("a", 50), road: { ...(road("a", 50) as Extract<ListItem, { kind: "road" }>).road, traffic: 100 } } as ListItem;
    const got = mixSpots([quiet, road("b", 80)], [spot("s"), spot("t")], { sort: "traffic", view: "drivers" }, by({ s: scores(60), t: scores(90) }), (s) => (s.id === "s" ? 200 : null));
    expect(ids(got)).toBe("s a t b");
  });

  it("stay after the roads that want a rating", () => {
    expect(ids(mixSpots(roads, [spot("s")], { sort: "overall", view: "bounties" }, by({ s: scores(90) })))).toBe("a b c d s");
  });

  it("use their own score only once it's done", () => {
    const own = (status: string) => ({ status, scores: { overall: 40 } }) as unknown as RoadScore;
    expect(spotScores(spot("s").spot, null, own("done"), null)?.overall).toBe(40);
    expect(spotScores(spot("s").spot, null, own("queued"), null)).toBeNull();
    expect(spotScores(spot("s", 1, { kind: "point" }).spot, null, own("done"), null)).toBeNull();
  });
});

describe("roads people added, in search", () => {
  const list = [
    spot("Clyde Fant Memorial Parkway").spot, spot("Arthur Ray Teague Parkway").spot,
    spot("Clyde Fant Meetup", 1, { kind: "point" }).spot, spot("Teague Lane", 1, { lat: 31, lng: -97 }).spot,
  ];
  const names = (q: string, st: [string, string, number, number, number, number] | null = null) => searchPublicRoads(list, q, st, [-93.7, 32.5], 3).map((s) => s.name);

  it("match any words, either spelling of Parkway, and never places", () => {
    expect(names("clyde fant")).toEqual(["Clyde Fant Memorial Parkway"]);
    expect(names("teague pkwy")).toEqual(["Arthur Ray Teague Parkway"]);
    expect(names("cl")).toEqual([]);
  });

  it("put a name starting with it first, and keep to a typed state", () => {
    expect(names("teague")).toEqual(["Teague Lane", "Arthur Ray Teague Parkway"]);
    expect(names("teague", ["Louisiana", "LA", -94.1, 28.9, -88.8, 33.1])).toEqual(["Arthur Ray Teague Parkway"]);
  });
});
