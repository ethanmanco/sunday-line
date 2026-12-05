import { describe, expect, it } from "vitest";
import { agreementText, ranks, spearman } from "../truth";

describe("truth set agreement", () => {
  it("ranks ties by their average", () => {
    expect(ranks([10, 30, 20, 20])).toEqual([1, 4, 2.5, 2.5]);
  });
  it("is 1 for the same order, -1 for the reverse, null when too few", () => {
    expect(spearman([1, 2, 3, 4, 5], [10, 20, 30, 40, 50])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4, 5], [50, 40, 30, 20, 10])).toBeCloseTo(-1);
    expect(spearman([1, 2, 3], [1, 2, 3])).toBeNull();
    expect(spearman([3, 3, 3, 3, 3], [1, 2, 3, 4, 5])).toBeNull();
    expect(agreementText(0.82)).toBe("strong (0.82)");
  });
});
