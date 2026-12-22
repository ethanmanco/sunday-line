import { describe, expect, it } from "vitest";
import { gloveboxFind, GLOVEBOX, searchEgg } from "../eggs";

describe("searchEgg", () => {
  it("answers whole phrases, whatever the case and punctuation", () => {
    expect(searchEgg("Are we there yet?")?.say).toBe("Not yet. That's the point.");
    expect(searchEgg("  shortcut ")?.say).toMatch(/no shortcuts/);
    expect(searchEgg("the long way home")?.say).toBe("Always take it.");
    expect(searchEgg("Sunday")?.sunday).toBe(true);
  });
  it("leaves real searches alone", () => {
    expect(searchEgg("Sunday River")).toBeNull();
    expect(searchEgg("Long Way Road")).toBeNull();
    expect(searchEgg("asheville")).toBeNull();
    expect(searchEgg("")).toBeNull();
  });
});

describe("gloveboxFind", () => {
  it("never repeats the last find", () => {
    for (const last of GLOVEBOX) for (const r of [0, 0.5, 0.999]) expect(gloveboxFind(last, () => r)).not.toBe(last);
  });
});
