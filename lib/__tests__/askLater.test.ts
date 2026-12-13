import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askLater } from "../askLater";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("askLater", () => {
  it("asks once and keeps the answer", async () => {
    const ask = vi.fn(async () => "checks");
    const a = askLater(ask, "none", 5000, 30000);
    expect(a.got()).toBeNull();
    expect(await a.get()).toBe("checks");
    expect(await a.get()).toBe("checks");
    expect(a.got()).toBe("checks");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("goes on without it after a while, and still passes on a late answer", async () => {
    const a = askLater(() => new Promise<string>((r) => setTimeout(() => r("late"), 20000)), "none", 5000, 30000);
    const heard = vi.fn();
    a.onAnswer(heard);
    const got = a.get();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await got).toBe("none");
    expect(await a.get()).toBe("none"); // at once: no second wait
    await vi.advanceTimersByTimeAsync(15000);
    expect(heard).toHaveBeenCalledWith("late");
    expect(await a.get()).toBe("late");
  });

  it("doesn't keep a failure: it asks again half a minute later", async () => {
    const ask = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("checks");
    const a = askLater<string>(ask, "none", 5000, 30000);
    const heard = vi.fn();
    a.onAnswer(heard);
    expect(await a.get()).toBe("none");
    expect(await a.get()).toBe("none");
    expect(ask).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30000);
    expect(await a.get()).toBe("checks");
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("tells a listener that comes after the answer, and not one that left", async () => {
    const a = askLater(async () => "checks", "none", 5000, 30000);
    const left = vi.fn();
    a.onAnswer(left)();
    await a.get();
    const after = vi.fn();
    a.onAnswer(after);
    expect(after).toHaveBeenCalledWith("checks");
    expect(left).not.toHaveBeenCalled();
  });
});
