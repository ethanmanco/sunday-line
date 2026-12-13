import { describe, expect, it, vi } from "vitest";
import { once } from "../serverData";

describe("once", () => {
  it("loads once and shares it", async () => {
    const load = vi.fn(async () => ({}));
    const get = once(load);
    expect(await get()).toBe(await get());
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("tries again after a failure", async () => {
    const get = once(vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValue("data"));
    await expect(get()).rejects.toThrow("no");
    expect(await get()).toBe("data");
  });
});
