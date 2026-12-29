import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { norm, type Places } from "../places";
import { linkedTown, linkedTrip, readTrip, townFor, writeTrip } from "../tripLink";
import { tripLine, tripPreview } from "../tripPreview";

const raw = JSON.parse(readFileSync("public/data/places.json", "utf8"));
const d: Places = { ...raw, norm: raw.places.map((p: [string]) => norm(p[0])) };
const [A, B] = ["0123456789ab", "ba9876543210"];

describe("a trip in a link (plans 160 and 163)", () => {
  it("reads two towns and the minutes", () => {
    expect(readTrip("knoxville-tn/asheville-nc/60")).toEqual({ from: "knoxville-tn", to: "asheville-nc", extra: 60, added: null, roads: [] });
    expect(readTrip("knoxville-tn/asheville-nc")?.extra).toBe(30);
    expect(readTrip("a-tn/b-nc/999")?.extra).toBe(180);
    expect(readTrip("a-tn/b-nc/1")?.extra).toBe(15);
    for (const bad of ["", "main", "knoxville-tn", "x/y/z", "knoxville-tn/<b>-nc", "a-tn/b-nc/60/55", `a-tn/b-nc/60/55-${A}x`]) expect(readTrip(bad)).toBeNull();
  });
  it("reads what the trip adds and its roads, and writes the same link", () => {
    for (const link of [`a-tn/b-nc/60/55-${A}-${B}`, `a-tn/b-nc/60/${A}`, "a-tn/b-nc/60"]) expect(writeTrip(readTrip(link)!)).toBe(link);
    expect(readTrip(`a-tn/b-nc/60/55-${A}-${B}`)).toMatchObject({ added: 55, roads: [A, B] });
    expect(readTrip(`a-tn/b-nc/60/${A}`)).toMatchObject({ added: null, roads: [A] });
    // Four roads at most, like a trip.
    expect(readTrip(`a-tn/b-nc/60/${[A, A, A, A, A].join("-")}`)).toBeNull();
  });
  it("comes from the address, or from after the # in older links", () => {
    expect(linkedTrip({ pathname: "/trip/a-tn/b-nc/45", hash: "" })?.extra).toBe(45);
    expect(linkedTrip({ pathname: "/trip", hash: "#a-tn/b-nc/45" })?.extra).toBe(45);
    expect(linkedTrip({ pathname: "/trip", hash: "" })).toBeNull();
  });
  it("finds the towns", () => {
    expect(linkedTown(d, "knoxville-tn")?.label).toBe("Knoxville, TN");
    expect(linkedTown(d, "asheville-nc")?.label).toBe("Asheville, NC");
    expect(linkedTown(d, "hot-springs-ar")?.label).toBe("Hot Springs, AR");
    expect(linkedTown(d, "nowhere-at-all-tn")).toBeNull();
  });
  it("names a town as itself, and anywhere else by the nearest town", () => {
    const knox = linkedTown(d, "knoxville-tn")!;
    expect(townFor(d, knox)).toEqual({ slug: "knoxville-tn", label: "Knoxville, TN", exact: true });
    const near: [number, number] = [knox.point[0] + 0.002, knox.point[1]];
    const home = townFor(d, { label: "12 Some Street, Knoxville, TN", point: near })!;
    expect(home).toMatchObject({ slug: "knoxville-tn", exact: false });
    // Every link it writes opens the town it says.
    for (const p of d.places.filter((_, i) => i % 400 === 0)) {
      const t = townFor(d, { label: "x", point: [p[2], p[3]] })!;
      expect(linkedTown(d, t.slug)?.label).toBe(t.label);
    }
  });
});

describe("a shared trip's preview (plan 163)", () => {
  it("says what the roads add", () => {
    const roads = [{}] as never;
    expect(tripLine({ roads, miles: 37.4, added: 55 })).toBe("37 good miles for 55 extra minutes");
    expect(tripLine({ roads, miles: 1.2, added: 1 })).toBe("1 good mile for 1 extra minute");
    expect(tripLine({ roads, miles: 60, added: 95 })).toBe("60 good miles for 1 h 35 min extra");
    expect(tripLine({ roads, miles: 60, added: null })).toBe("60 good miles");
    expect(tripLine({ roads: [], miles: 0, added: null })).toBeNull();
  });
  it("is only for two towns it knows", async () => {
    expect(await tripPreview(["knoxville-tn", "asheville-nc", "60"])).toMatchObject({ from: { label: "Knoxville, TN" }, roads: [], extra: 60 });
    for (const bad of [["knoxville-tn"], ["nowhere-at-all-tn", "asheville-nc"], ["knoxville-tn", "knoxville-tn"]]) expect(await tripPreview(bad)).toBeNull();
  });
});
