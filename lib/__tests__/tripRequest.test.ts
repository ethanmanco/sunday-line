import { describe, expect, it } from "vitest";
import { tripRequest } from "../tripRequest";

const a = [-94.16, 36.06], b = [-92.29, 34.75];
describe("tripRequest", () => {
  it("takes a trip's points, rounded to about a meter", () => {
    expect(tripRequest({ kind: "route", points: [[-94.1600001, 36.06], b] })).toEqual({ kind: "route", points: [a, b] });
    expect(tripRequest({ kind: "table", points: Array(58).fill(a) })?.points).toHaveLength(58);
  });
  it("refuses anything else", () => {
    for (const bad of [
      null, "x", {}, { kind: "route" }, { kind: "matrix", points: [a, b] }, { kind: "route", points: [a] }, { kind: "route", points: Array(11).fill(a) }, { kind: "table", points: Array(59).fill(a) },
      { kind: "route", points: [a, ["-92", "34"]] }, { kind: "route", points: [a, [2.35, 48.85]] }, { kind: "route", points: [a, [NaN, 34]] }, { kind: "route", points: [a, [-92, 34, 1]] },
      { kind: "route", points: [a, [-122.4, 37.8]] },
    ]) expect(tripRequest(bad)).toBeNull();
  });
});
