import { describe, expect, it } from "vitest";
import { canRateSpot, spotIdRange, spotRatingId } from "../spotRatings";

const ID = "b7b756f9-2212-44e3-8a31-e4b8e4398270";

describe("rating a road that isn't scored", () => {
  it("uses an ID the ratings tables take", () => {
    expect(spotRatingId(ID)).toBe("b7b756f92212");
    expect(spotRatingId(ID)).toMatch(/^[a-f0-9]{12}$/);
  });
  it("finds the spot again from it", () => {
    const [a, b] = spotIdRange(spotRatingId(ID));
    expect(a <= ID && ID <= b).toBe(true);
  });
  it("keeps private roads and places out", () => {
    expect(canRateSpot({ kind: "road", public_status: "approved" })).toBe(true);
    expect(canRateSpot({ kind: "road", public_status: "pending" })).toBe(true);
    expect(canRateSpot({ kind: "road", public_status: "private" as never })).toBe(false);
    expect(canRateSpot({ kind: "point", public_status: "approved" })).toBe(false);
  });
});
