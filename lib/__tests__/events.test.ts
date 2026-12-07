import { describe, expect, it } from "vitest";
import { dropRoadFromStops, moveStopDraft, routeTimeline, stopsPayload, type EventStop, type StopDraft } from "../events";

const stop = (position: number, after_road: number, name = `S${position}`): EventStop => ({
  event_id: "e", position, after_road, purpose: "regroup", at: null, note: null, spot_id: null, name,
  kind: null, category: null, lat: 0, lng: 0,
});

describe("routeTimeline", () => {
  it("puts stops after their road, and before-the-route stops first", () => {
    const items = routeTimeline(["A", "B"], [stop(2, 2, "lunch"), stop(1, 1, "regroup"), stop(3, 0, "gas")]);
    expect(items.map((i) => (i.type === "road" ? i.road : i.stop.name))).toEqual(["gas", "A", "regroup", "B", "lunch"]);
  });

  it("keeps a stop past the route's end at the end", () => {
    const items = routeTimeline(["A"], [stop(1, 3, "finish")]);
    expect(items.map((i) => (i.type === "road" ? i.road : i.stop.name))).toEqual(["A", "finish"]);
  });
});

describe("stopsPayload", () => {
  const draft = (d: Partial<StopDraft>): StopDraft => ({ key: "k", spot_id: null, after_road: 1, purpose: "regroup", at: "", note: "", ...d });

  it("orders by road, then as listed, and drops road-end stops with no road", () => {
    const out = stopsPayload([
      draft({ after_road: 2, spot_id: "s2", at: "2026-12-13T12:00" }),
      draft({ after_road: 2, spot_id: "s1", at: "2026-12-13T11:00" }),
      draft({ after_road: 0 }),
      draft({ after_road: 1, note: "  wait for everyone " }),
    ], 2);
    expect(out.map((s) => [s.spot_id, s.after_road])).toEqual([[null, 1], ["s2", 2], ["s1", 2]]);
    expect(out[0].note).toBe("wait for everyone");
    expect(out[2].at).toBe(new Date("2026-12-13T11:00").toISOString());
  });

  it("pulls a spot stop back when the route got shorter", () => {
    expect(stopsPayload([draft({ spot_id: "s", after_road: 5 })], 2)[0].after_road).toBe(2);
  });
});

describe("moving stops", () => {
  const d = (key: string, after_road: number, spot_id: string | null = "s"): StopDraft =>
    ({ key, spot_id, after_road, purpose: "regroup", at: "", note: "" });
  const order = (list: StopDraft[]) => stopsPayload(list, 3).map((s) => s.after_road);
  const keys = (list: StopDraft[]) => [...list].sort((a, b) => a.after_road - b.after_road).map((s) => s.key);

  it("swaps with the stop next to it after the same road", () => {
    const out = moveStopDraft([d("a", 1), d("b", 1)], "b", -1, 3);
    expect(out.map((s) => s.key)).toEqual(["b", "a"]);
  });

  it("passes a road: up lands last after the road before, down first after the road it passed", () => {
    const up = moveStopDraft([d("a", 1), d("b", 2)], "b", -1, 3);
    expect(up.map((s) => [s.key, s.after_road])).toEqual([["a", 1], ["b", 1]]);
    const down = moveStopDraft([d("a", 1), d("b", 2)], "a", 1, 3);
    expect(down.map((s) => [s.key, s.after_road])).toEqual([["a", 2], ["b", 2]]);
    expect(order(down)).toEqual([2, 2]);
  });

  it("stops at the ends of the drive, and keeps a road-end stop after a road", () => {
    expect(moveStopDraft([d("a", 0)], "a", -1, 3)[0].after_road).toBe(0);
    expect(moveStopDraft([d("a", 3)], "a", 1, 3)[0].after_road).toBe(3);
    expect(moveStopDraft([d("a", 1, null)], "a", -1, 3)[0].after_road).toBe(1);
    expect(keys(moveStopDraft([d("a", 0), d("b", 1)], "a", 1, 3))).toEqual(["a", "b"]);
  });

  it("taking a road off moves the stops after it back one road", () => {
    expect(dropRoadFromStops([d("a", 1), d("b", 2), d("c", 3)], 2).map((s) => s.after_road)).toEqual([1, 1, 2]);
  });
});
