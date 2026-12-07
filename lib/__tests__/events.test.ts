import { describe, expect, it } from "vitest";
import { routeTimeline, stopsPayload, type EventStop, type StopDraft } from "../events";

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

  it("orders by road, then time, and drops road-end stops with no road", () => {
    const out = stopsPayload([
      draft({ after_road: 2, spot_id: "s2", at: "2026-12-13T12:00" }),
      draft({ after_road: 2, spot_id: "s1", at: "2026-12-13T11:00" }),
      draft({ after_road: 0 }),
      draft({ after_road: 1, note: "  wait for everyone " }),
    ], 2);
    expect(out.map((s) => [s.spot_id, s.after_road])).toEqual([[null, 1], ["s1", 2], ["s2", 2]]);
    expect(out[0].note).toBe("wait for everyone");
    expect(out[1].at).toBe(new Date("2026-12-13T11:00").toISOString());
  });

  it("pulls a spot stop back when the route got shorter", () => {
    expect(stopsPayload([draft({ spot_id: "s", after_road: 5 })], 2)[0].after_road).toBe(2);
  });
});
