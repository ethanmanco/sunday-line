import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Runs the real public/sw.js against a small stand-in for the browser's caches.

const SITE = "https://site.test";
const DAY = 86400000;
const key = (r: string | { url: string }) => new URL(typeof r === "string" ? r : r.url, SITE).href;

class FakeCache {
  held = new Map<string, Response>();
  async put(r: string | { url: string }, res: Response) {
    const body = await res.text();
    this.held.set(key(r), new Response(body, { status: res.status, headers: res.headers }));
  }
  async match(r: string | { url: string }) {
    return this.held.get(key(r))?.clone();
  }
  async keys() {
    return [...this.held.keys()].map((url) => ({ url }));
  }
  async delete(r: string | { url: string }) {
    return this.held.delete(key(r));
  }
}

let stores: Map<string, FakeCache>;
let tabs: { id: string }[];
let network: (url: string) => Promise<Response>;
let onFetch: (e: unknown) => void;

const store = (name: string) => {
  if (!stores.has(name)) stores.set(name, new FakeCache());
  return stores.get(name)!;
};

/** Starts the worker again, as a browser does: what's saved stays, what's in memory doesn't. */
function start() {
  const listeners: Record<string, (e: unknown) => void> = {};
  const self = {
    location: { href: `${SITE}/sw.js`, origin: SITE },
    addEventListener: (type: string, f: (e: unknown) => void) => void (listeners[type] = f),
    clients: { matchAll: async () => tabs },
  };
  const caches = {
    open: async (name: string) => store(name),
    match: (r: { url: string }, o: { cacheName: string }) => store(o.cacheName).match(r),
    keys: async () => [...stores.keys()],
  };
  new Function("self", "caches", "fetch", readFileSync("public/sw.js", "utf8"))(self, caches, (r: { url: string }) => network(r.url));
  onFetch = listeners.fetch;
}

/** Asks the worker for an address; resolves once it has also finished its work afterwards. */
async function ask(path: string, mode = "cors"): Promise<string> {
  const later: Promise<unknown>[] = [];
  let answer: Promise<Response> | undefined;
  onFetch({
    request: { url: key(path), method: "GET", mode }, clientId: "", resultingClientId: "new",
    respondWith: (p: Promise<Response>) => void (answer = p), waitUntil: (p: Promise<unknown>) => void later.push(p),
  });
  const text = await (await answer!).text();
  await Promise.all(later);
  await vi.advanceTimersByTimeAsync(0);
  return text;
}

const after = (ms: number, text: string) => new Promise<Response>((r) => setTimeout(() => r(new Response(text)), ms));
const home = (...files: string[]) => files.map((f) => `<script src="/_next/static/${f}"></script>`).join("");

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-13T12:00:00Z") });
  stores = new Map();
  tabs = [];
  start();
});
afterEach(() => void vi.useRealTimers());

describe("a slow network", () => {
  it("is waited for when there's no saved copy", async () => {
    network = () => after(9000, "fresh");
    const got = ask("/data/us/index.json");
    await vi.advanceTimersByTimeAsync(9000);
    expect(await got).toBe("fresh");
  });

  it("gives way to a saved copy after 6 seconds", async () => {
    await store("sl-data-v1").put("/data/us/index.json", new Response("saved"));
    network = () => after(60000, "fresh");
    const got = ask("/data/us/index.json");
    await vi.advanceTimersByTimeAsync(6000);
    expect(await got).toBe("saved");
  });

  it("still opens the right page, not the home page", async () => {
    await store("sl-pages-v1").put("/", new Response("home"));
    network = () => after(9000, "the road");
    const got = ask("/road/abc", "navigate");
    await vi.advanceTimersByTimeAsync(9000);
    expect(await got).toBe("the road");
  });
});

describe("no signal", () => {
  beforeEach(async () => {
    await store("sl-pages-v1").put("/", new Response("home"));
    network = async () => { throw new Error("offline"); };
  });

  it("opens the saved home page", async () => {
    expect(await ask("/", "navigate")).toBe("home");
    expect(await ask("/road/abc", "navigate")).toBe("home");
  });

  it("never puts the home page at a sign-in address", async () => {
    await expect(ask("/auth/google", "navigate")).rejects.toThrow("offline");
    await expect(ask("/signin", "navigate")).rejects.toThrow("offline");
  });
});

describe("the map's helper file", () => {
  it("is kept by version, so a new version is never served the old file", async () => {
    network = async (url) => new Response(url.endsWith("6.16.0") ? "old" : "new");
    expect(await ask("/maplibre/maplibre-gl-worker.mjs?v=6.16.0")).toBe("old");
    expect(await ask("/maplibre/maplibre-gl-worker.mjs?v=6.20.0")).toBe("new");
    network = async () => { throw new Error("offline"); };
    expect(await ask("/maplibre/maplibre-gl-worker.mjs?v=6.20.0")).toBe("new");
  });
});

describe("files from an old version of the site", () => {
  const saved = () => [...store("sl-static-v1").held.keys()].map((u) => u.replace(`${SITE}/_next/static/`, "")).sort();

  /** Version 1 (a.js, and lazy.js which the page doesn't name), then version 2 ten days later. */
  async function twoVersions() {
    network = async (url) => new Response(new URL(url).pathname === "/" ? home("a.js", "same.js") : "js");
    await ask("/", "navigate");
    for (const f of ["a.js", "same.js", "lazy.js"]) await ask(`/_next/static/${f}`);
    await store("sl-offline-v1").put("/data/us/cells/1_1.json", new Response("kept road"));
    vi.setSystemTime(Date.now() + 10 * DAY);
    start();
    network = async (url) => new Response(new URL(url).pathname === "/" ? home("b.js", "same.js") : "js");
  }

  it("go when the new home page is saved and they've been unused for a week", async () => {
    await twoVersions();
    await ask("/", "navigate");
    expect(saved()).toEqual(["same.js"]);
    expect(store("sl-offline-v1").held.size).toBe(1);
  });

  it("stay while another tab is open, and go the next time", async () => {
    await twoVersions();
    tabs = [{ id: "other" }];
    await ask("/", "navigate");
    expect(saved()).toEqual(["a.js", "lazy.js", "same.js"]);
    tabs = [];
    await ask("/", "navigate");
    expect(saved()).toEqual(["same.js"]);
  });

  it("stay while they're still being used", async () => {
    await twoVersions();
    await ask("/_next/static/lazy.js");
    await ask("/", "navigate");
    expect(saved()).toEqual(["lazy.js", "same.js"]);
  });

  it("get a week from now if they were saved before files were marked", async () => {
    await store("sl-static-v1").put("/_next/static/older.js", new Response("js"));
    await twoVersions();
    expect(saved()).toContain("older.js"); // marked when version 1 was saved
    await ask("/", "navigate");
    expect(saved()).not.toContain("older.js");
  });
});
