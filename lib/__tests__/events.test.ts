import { describe, expect, it } from "vitest";
import {
  dropRoadFromStops, fitStops, fromZoneInput, inputLabel, moveStopDraft, routeTimeline, shiftInput, stopDrafts, stopsPayload, toZoneInput,
  type EventStop, type StopDraft,
} from "../events";

const TZ = "America/Chicago";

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
    ], 2, TZ);
    expect(out.map((s) => [s.spot_id, s.after_road])).toEqual([[null, 1], ["s2", 2], ["s1", 2]]);
    expect(out[0].note).toBe("wait for everyone");
    expect(out[2].at).toBe("2026-12-13T17:00:00.000Z");
  });

  it("pulls a spot stop back when the route got shorter", () => {
    expect(stopsPayload([draft({ spot_id: "s", after_road: 5 })], 2, TZ)[0].after_road).toBe(2);
  });
});

describe("moving stops", () => {
  const d = (key: string, after_road: number, spot_id: string | null = "s"): StopDraft =>
    ({ key, spot_id, after_road, purpose: "regroup", at: "", note: "" });
  const order = (list: StopDraft[]) => stopsPayload(list, 3, TZ).map((s) => s.after_road);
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

describe("a stop whose place was saved before", () => {
  it("keeps the saved place when its spot was deleted, and isn't taken for a road's end", () => {
    const saved: EventStop = { ...stop(2, 0, "Diner"), kind: "point", category: null };
    const [d] = stopDrafts([saved], TZ);
    expect([d.spot_id, d.kept]).toEqual([null, 2]);
    expect(stopsPayload([d], 1, TZ)).toMatchObject([{ spot_id: null, kept: 2, after_road: 0 }]);
    expect(stopDrafts([stop(1, 1)], TZ)[0].kept).toBeNull();
  });
});

describe("fitStops", () => {
  const d = (key: string, after_road: number, spot_id: string | null = null): StopDraft =>
    ({ key, spot_id, after_road, purpose: "regroup", at: "", note: "" });

  it("moves stops past the end back to the last road", () => {
    const out = fitStops([d("a", 1), d("b", 3), d("c", 3, "s")], 2);
    expect(out.stops.map((s) => s.after_road)).toEqual([1, 2, 2]);
    expect([out.moved, out.dropped]).toEqual([2, 0]);
  });

  it("with no roads left, drops road-end stops and keeps the ones with a place", () => {
    const out = fitStops([d("a", 1), d("b", 2, "s")], 0);
    expect(out.stops.map((s) => [s.key, s.after_road])).toEqual([["b", 0]]);
    expect([out.moved, out.dropped]).toEqual([1, 1]);
  });
});

describe("times on the event's clock", () => {
  it("reads and writes in the event's zone, whatever zone the device is in", () => {
    expect(toZoneInput("2026-12-13T15:00:00Z", TZ)).toBe("2026-12-13T09:00");
    expect(toZoneInput("2026-12-13T06:30:00Z", TZ)).toBe("2026-12-13T00:30");
    expect(fromZoneInput("2026-12-13T09:00", TZ).toISOString()).toBe("2026-12-13T15:00:00.000Z");
    expect(fromZoneInput("2026-07-04T09:00", "America/Los_Angeles").toISOString()).toBe("2026-07-04T16:00:00.000Z");
  });

  it("gets both sides of a clock change right", () => {
    // 2026-03-08, 2 AM Central springs forward; 2026-11-01, 2 AM falls back.
    for (const t of ["2026-03-08T01:30", "2026-03-08T03:30", "2026-11-01T00:30", "2026-11-01T02:30"]) {
      expect(toZoneInput(fromZoneInput(t, TZ).toISOString(), TZ)).toBe(t);
    }
    expect(fromZoneInput("2026-03-08T03:30", TZ).toISOString()).toBe("2026-03-08T08:30:00.000Z");
  });

  it("moves other times along with the start", () => {
    expect(shiftInput("2026-12-13T11:15", "2026-12-13T09:00", "2026-12-20T10:00")).toBe("2026-12-20T12:15");
    expect(shiftInput("2026-12-13T11:15", "", "2026-12-20T10:00")).toBe("2026-12-13T11:15");
  });

  it("labels a typed time as typed", () => {
    expect(inputLabel("2026-12-13T09:05")).toMatch(/Sun.*9:05/);
    expect(inputLabel("")).toBe("");
  });
});

it("a date box can hold a half-typed or six-digit year without breaking the form", () => {
  for (const bad of ["20270-01-10T09:00", "", "2027-13-40T09:00", "abc"]) {
    expect(Number.isNaN(fromZoneInput(bad, "America/Chicago").getTime())).toBe(true);
  }
  expect(fromZoneInput("2027-01-10T09:00", "America/Chicago").toISOString()).toBe("2027-01-10T15:00:00.000Z");
});
