import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { norm, type Places } from "../places";
import { linkedTown, linkedTrip } from "../tripTo";

const raw = JSON.parse(readFileSync("public/data/places.json", "utf8"));
const d: Places = { ...raw, norm: raw.places.map((p: [string]) => norm(p[0])) };

describe("a trip in a link (plan 160)", () => {
  it("reads two towns and the minutes", () => {
    expect(linkedTrip("#knoxville-tn/asheville-nc/60")).toEqual({ from: "knoxville-tn", to: "asheville-nc", extra: 60 });
    expect(linkedTrip("#knoxville-tn/asheville-nc")?.extra).toBe(30);
    expect(linkedTrip("#a-tn/b-nc/999")?.extra).toBe(180);
    expect(linkedTrip("#a-tn/b-nc/1")?.extra).toBe(15);
    for (const bad of ["", "#main", "#knoxville-tn", "#x/y/z", "#knoxville-tn/<b>-nc"]) expect(linkedTrip(bad)).toBeNull();
  });
  it("finds the towns", () => {
    expect(linkedTown(d, "knoxville-tn")?.label).toBe("Knoxville, TN");
    expect(linkedTown(d, "asheville-nc")?.label).toBe("Asheville, NC");
    expect(linkedTown(d, "hot-springs-ar")?.label).toBe("Hot Springs, AR");
    expect(linkedTown(d, "nowhere-at-all-tn")).toBeNull();
  });
});
