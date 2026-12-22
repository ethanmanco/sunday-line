import { describe, expect, it } from "vitest";
import { addSpotsToGroup, pickMessage, pickRows, spotStop, stretchKey, type MySpot } from "../spotPicks";
import { encodePolyline, type Spot } from "../spots";

const ROAD = "abcdef012345";
const spot = (id: string, over: Partial<MySpot> = {}): MySpot => ({
  id, owner_id: "me", kind: "road", name: id, description: null, category: null, lat: 35, lng: -83, road_id: null, road_region: null,
  start_frac: null, end_frac: null, line: encodePolyline([[-83, 35], [-83.1, 35.1]]), show_on_profile: false, public_status: "none",
  public_note: null, submitted_at: null, reviewed_at: null, created_at: "", links: [], ...over,
});
const blocks = (rows: ReturnType<typeof pickRows>) => rows.map((r) => [r.spot.id, r.block]);

describe("adding saved spots to a group (plan 72)", () => {
  const open = { id: "g", visibility: "public" };
  it("lists what can go in first, and says why the rest can't", () => {
    const mine = [
      spot("in", { links: [{ group_id: "g", status: "accepted" }] }),
      spot("sent", { links: [{ group_id: "g", status: "proposed" }] }),
      spot("dup", { road_id: ROAD }),
      spot("secret", { links: [{ group_id: "p", status: "accepted" }] }),
      spot("ok"),
      spot("elsewhere", { links: [{ group_id: "h", status: "accepted" }] }),
    ];
    const theirs = [spot("x", { owner_id: "them", road_id: ROAD })];
    expect(blocks(pickRows(mine, open, theirs, new Set(["p"])))).toEqual([
      ["ok", null], ["elsewhere", null], ["in", "here"], ["sent", "waiting"], ["dup", "sameRoad"], ["secret", "private"],
    ]);
    // A private group takes a spot from another private group.
    expect(blocks(pickRows([mine[3]], { id: "g", visibility: "private" }, [], new Set(["p", "g"])))).toEqual([["secret", null]]);
  });

  it("a different stretch of the same road isn't the same spot", () => {
    const part = spot("part", { road_id: ROAD, start_frac: 0.2, end_frac: 0.6 });
    expect(stretchKey(part)).not.toBe(stretchKey(spot("whole", { road_id: ROAD })));
    expect(blocks(pickRows([part], open, [spot("x", { road_id: ROAD })], new Set()))).toEqual([["part", null]]);
    expect(stretchKey(spot("place", { kind: "point" }))).toBeNull();
    expect(stretchKey(spot("drawn"))).toBeNull();
  });

  it("adds them one by one and keeps count of what failed", async () => {
    const answers: Record<string, { data: string | null; error: { message: string } | null }> = {
      a: { data: "accepted", error: null }, b: { data: "accepted", error: null },
      c: { data: null, error: { message: "A spot in a private group can't go in a public group." } },
      d: { data: null, error: { message: "network" } },
    };
    const sb = { rpc: async (_: string, p: { p_spot: string }) => answers[p.p_spot] } as unknown as Parameters<typeof addSpotsToGroup>[0];
    const r = await addSpotsToGroup(sb, ["a", "b", "c", "d"], "g");
    expect(r).toEqual({ added: ["a", "b"], suggested: [], failed: ["c", "d"], privateOnes: 1 });
    expect(pickMessage(r, "Sunday Crew")).toBe("Added 2 spots to Sunday Crew. 1 spot in a private group can't go in a public one. Couldn't add 1 spot. Try again.");
    expect(pickMessage({ added: [], suggested: ["a"], failed: [], privateOnes: 0 }, "Crew")).toBe("Suggested 1 spot to Crew. A manager will accept it.");
  });

  it("turns a saved road into a stop on a drive; places and drawn roads aren't stops", () => {
    const s = spotStop(spot("r", { road_id: ROAD, name: "Ridge" }) as Spot)!;
    expect(s).toMatchObject({ id: ROAD, name: "Ridge", start: [-83, 35], end: [-83.1, 35.1] });
    expect(s.miles).toBeGreaterThan(8);
    expect(spotStop(spot("drawn"))).toBeNull();
    expect(spotStop(spot("p", { kind: "point", road_id: null, line: null }))).toBeNull();
  });
});
