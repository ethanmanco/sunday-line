import { describe, expect, it } from "vitest";
import { memoryCache } from "../memoryCache";

function counted(max: number, ttl: number) {
  const loads: string[] = [];
  let t = 0;
  let fail = false;
  const c = memoryCache<string>(async (k) => {
    loads.push(k);
    if (fail) throw new Error("down");
    return k.toUpperCase();
  }, max, ttl, () => t);
  return { c, loads, tick: (ms: number) => { t += ms; }, setFail: (f: boolean) => { fail = f; } };
}

describe("memoryCache", () => {
  it("loads a key once, and shares a load in progress", async () => {
    const { c, loads } = counted(3, 1000);
    expect(await Promise.all([c.get("a"), c.get("a")])).toEqual(["A", "A"]);
    expect(await c.get("a")).toBe("A");
    expect(loads).toEqual(["a"]);
  });

  it("loads again after the time is up", async () => {
    const { c, loads, tick } = counted(3, 1000);
    await c.get("a");
    tick(999);
    await c.get("a");
    expect(loads).toEqual(["a"]);
    tick(1);
    await c.get("a");
    expect(loads).toEqual(["a", "a"]);
  });

  it("drops the least recently used past the limit", async () => {
    const { c, loads } = counted(2, 1000);
    await c.get("a");
    await c.get("b");
    await c.get("a");
    await c.get("c"); // b goes
    await c.get("a");
    await c.get("b");
    expect(loads).toEqual(["a", "b", "c", "b"]);
  });

  it("doesn't keep a failed load", async () => {
    const { c, loads, setFail } = counted(2, 1000);
    setFail(true);
    await expect(c.get("a")).rejects.toThrow("down");
    setFail(false);
    expect(await c.get("a")).toBe("A");
    expect(loads).toEqual(["a", "a"]);
  });
});
