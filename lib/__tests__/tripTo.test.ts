import { describe, expect, it } from "vitest";
import type { Trip } from "../planTrip";
import { keepTrip, keptTrip, tripTo, type TripPlace } from "../tripTo";

const town = (label: string): TripPlace => ({ label, point: [-90, 35] });
describe("a trip asked for from the search", () => {
  it("fills in the destination", () => {
    tripTo(town("Asheville, NC"));
    expect(keptTrip()).toMatchObject({ from: null, to: { label: "Asheville, NC" }, via: [], extra: 30, trip: null });
  });
  it("keeps the last trip when it's going to the same town, or none was picked", () => {
    keepTrip({ from: town("Dallas, TX"), to: town("Asheville, NC"), via: [town("Memphis, TN")], extra: 60, loop: { total: 180, out: 60 }, trip: {} as Trip, picks: [1], drive: null });
    const was = keptTrip();
    tripTo(town("Asheville, NC"));
    tripTo(null);
    expect(keptTrip()).toBe(was);
  });
  it("starts over for a new town, from the same place with the same time to spare", () => {
    tripTo(town("Knoxville, TN"));
    expect(keptTrip()).toEqual({ from: town("Dallas, TX"), to: town("Knoxville, TN"), via: [], extra: 60, loop: { total: 180, out: 60 }, trip: null, picks: [], drive: null });
  });
});
