import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyticsUrl, isBot, pageForPath, PERSON_MS, SEEN_KEY, VISIT_SOURCES, visitorKind, visitSource } from "../viewCount";
import { statsDay } from "../time";

describe("pageForPath", () => {
  it("counts the kind of page only", () => {
    expect(pageForPath("/")).toEqual({ page: "map" });
    expect(pageForPath("/?spot=abc")).toEqual({ page: "map" });
    expect(pageForPath("/g/xyz123")).toEqual({ page: "group" });
    expect(pageForPath("/u/someone")).toEqual({ page: "profile" });
    expect(pageForPath("/e/1234")).toEqual({ page: "event" });
    expect(pageForPath("/messages/abc")).toEqual({ page: "messages" });
    expect(pageForPath("/groups/new")).toEqual({ page: "groups" });
    expect(pageForPath("/auth/confirm")).toEqual({ page: "signin" });
    expect(pageForPath("/nowhere")).toEqual({ page: "other" });
  });

  it("never keeps invite tokens", () => {
    expect(pageForPath("/j/secret-token-value")).toEqual({ page: "join" });
  });

  it("counts the road on road pages, only when the id looks like one", () => {
    expect(pageForPath("/road/0123456789ab")).toEqual({ page: "road", road: "0123456789ab" });
    expect(pageForPath("/road/not-a-road")).toEqual({ page: "road" });
  });

  it("does not count the admin pages", () => {
    expect(pageForPath("/admin/stats")).toBeNull();
    expect(pageForPath("/admin/roads")).toBeNull();
  });
});

describe("analyticsUrl", () => {
  it("drops ids, queries and the #part", () => {
    expect(analyticsUrl("https://sundayline.app/?spot=abc#x")).toBe("https://sundayline.app/");
    expect(analyticsUrl("https://sundayline.app/g/xyz123")).toBe("https://sundayline.app/g/[id]");
    expect(analyticsUrl("https://sundayline.app/messages/abc-def")).toBe("https://sundayline.app/messages");
    expect(analyticsUrl("https://sundayline.app/u/someone")).toBe("https://sundayline.app/u/[username]");
    expect(analyticsUrl("https://sundayline.app/j/secret-token-value?x=1")).toBe("https://sundayline.app/j/[invite]");
  });

  it("keeps public road ids", () => {
    expect(analyticsUrl("https://sundayline.app/road/0123456789ab?from=share")).toBe("https://sundayline.app/road/0123456789ab");
  });

  it("keeps the state pages, which are public", () => {
    expect(analyticsUrl("https://sundayline.app/best-driving-roads?x=1")).toBe("https://sundayline.app/best-driving-roads");
    expect(analyticsUrl("https://sundayline.app/best-driving-roads/new-mexico/")).toBe("https://sundayline.app/best-driving-roads/new-mexico");
    expect(analyticsUrl("https://sundayline.app/best-driving-roads/north-carolina/asheville")).toBe("https://sundayline.app/best-driving-roads/north-carolina/asheville");
    expect(analyticsUrl("https://sundayline.app/best-driving-roads/a/b/c")).toBe("https://sundayline.app/other");
    expect(pageForPath("/best-driving-roads/north-carolina/asheville")).toEqual({ page: "state" });
    expect(pageForPath("/best-driving-roads/tennessee")).toEqual({ page: "state" });
    expect(pageForPath("/best-driving-roads")).toEqual({ page: "state" });
  });

  it("sends nothing for the admin pages or bad addresses", () => {
    expect(analyticsUrl("https://sundayline.app/admin/stats")).toBeNull();
    expect(analyticsUrl("not a url")).toBeNull();
  });
});

describe("visitorKind", () => {
  function store(start?: string) {
    const m = new Map<string, string>(start ? [[SEEN_KEY, start]] : []);
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  }

  it("counts a device's first visit as new, once", () => {
    const s = store();
    expect(visitorKind(s, "2026-12-03")).toBe("visitor_new");
    expect(visitorKind(s, "2026-12-03")).toBeNull();
  });

  it("counts a later day as returning, once that day", () => {
    const s = store("2026-12-01");
    expect(visitorKind(s, "2026-12-03")).toBe("visitor_return");
    expect(visitorKind(s, "2026-12-03")).toBeNull();
    expect(visitorKind(s, "2026-12-04")).toBe("visitor_return");
  });

  it("keeps only the last day", () => {
    const s = store();
    visitorKind(s, "2026-12-03");
    visitorKind(s, "2026-12-05");
    expect([...s.m.entries()]).toEqual([[SEEN_KEY, "2026-12-05"]]);
  });
});

describe("statsDay", () => {
  it("uses Central time", () => {
    // 3 AM UTC on Dec 4 is still Dec 3 in Central time.
    expect(statsDay(new Date("2026-12-04T03:00:00Z"))).toBe("2026-12-03");
    expect(statsDay(new Date("2026-12-04T07:00:00Z"))).toBe("2026-12-04");
  });
});

describe("visitSource", () => {
  const here = "https://sundayline.app/best-driving-roads/texas";
  it("names search engines, AI chats and social sites by a fixed word", () => {
    expect(visitSource("https://www.google.com/", here)).toBe("google");
    expect(visitSource("https://www.google.co.uk/", here)).toBe("google");
    expect(visitSource("android-app://com.google.android.googlequicksearchbox/", here)).toBe("google");
    expect(visitSource("https://gemini.google.com/app", here)).toBe("ai");
    expect(visitSource("https://chatgpt.com/", here)).toBe("ai");
    expect(visitSource("https://www.bing.com/search?q=roads", here)).toBe("bing");
    expect(visitSource("https://duckduckgo.com/", here)).toBe("duckduckgo");
    expect(visitSource("https://search.yahoo.com/", here)).toBe("other_search");
    expect(visitSource("https://old.reddit.com/r/Driving/", here)).toBe("reddit");
    expect(visitSource("https://l.facebook.com/l.php?u=x", here)).toBe("facebook");
    expect(visitSource("https://t.co/abc", here)).toBe("x");
    expect(visitSource("https://x.com/someone", here)).toBe("x");
    expect(visitSource("https://www.youtube.com/watch?v=1", here)).toBe("youtube");
  });

  it("calls everything else another site, and no referrer or this site direct", () => {
    expect(visitSource("https://dropbox.com/", here)).toBe("other_site");
    expect(visitSource("https://notgoogle.com/", here)).toBe("other_site");
    expect(visitSource("", here)).toBe("direct");
    expect(visitSource("https://sundayline.app/road/0123456789ab", here)).toBe("direct");
    expect(visitSource("not a url", here)).toBe("direct");
  });

  it("goes by a ?ref= or utm_source= tag first, and only ever returns a word from the list", () => {
    expect(visitSource("", "https://sundayline.app/best-driving-roads/texas?ref=reddit")).toBe("reddit");
    expect(visitSource("https://www.google.com/", "https://sundayline.app/?utm_source=Facebook")).toBe("facebook");
    expect(visitSource("", "https://sundayline.app/?ref=my-secret-club")).toBe("other_site");
    for (const ref of ["", "https://example.org/a?b=c", "https://www.google.de/"]) {
      expect(VISIT_SOURCES).toContain(visitSource(ref, "https://sundayline.app/?ref=whatever"));
    }
  });
});

describe("isBot", () => {
  const bot = (userAgent: string, webdriver = false) => isBot({ userAgent, webdriver });
  const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";

  it("knows the crawlers seen on the site", () => {
    const nexus = "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.8127.107 Mobile Safari/537.36";
    expect(bot(`${nexus} (compatible; Googlebot/2.1; +http://www.google.com/bot.html)`)).toBe(true);
    expect(bot(`${nexus} (compatible; GoogleOther)`)).toBe(true);
    expect(bot("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.8154.107 Safari/537.36")).toBe(true);
    expect(bot("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Reflectionbot/1.0; +https://reflection.ai/bot) Chrome/159.0.0.0 Safari/537.36")).toBe(true);
    expect(bot("Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)")).toBe(true);
    expect(bot("facebookexternalhit/1.1")).toBe(true);
  });

  it("knows a browser driven by a program", () => {
    expect(bot(CHROME, true)).toBe(true);
  });

  it("counts people, in browsers and inside apps", () => {
    expect(bot(CHROME)).toBe(false);
    expect(bot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(bot("Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.8154.57 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(bot("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0")).toBe(false);
    expect(bot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/390.0 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(bot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/540.0;FBDV/iPhone17,1]")).toBe(false);
    expect(bot("Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP4A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.0.0 Mobile Safari/537.36 Reddit/2026.50")).toBe(false);
    expect(bot("Mozilla/5.0 (Linux; Android 10; CUBOT X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36")).toBe(false);
  });
});

describe("whenPersonHere", () => {
  // Stand-ins for the page: tests run without a browser.
  let page: EventTarget & { visibilityState: string };
  let win: EventTarget;
  let whenPersonHere: (then: () => void) => void;
  const trusted = (type: string) => Object.defineProperty(new Event(type), "isTrusted", { value: true });

  beforeEach(async () => {
    vi.useFakeTimers();
    page = Object.assign(new EventTarget(), { visibilityState: "visible" });
    win = new EventTarget();
    vi.stubGlobal("document", page);
    vi.stubGlobal("window", win);
    vi.resetModules();
    ({ whenPersonHere } = await import("../viewCount"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("waits for 10 seconds on screen", () => {
    const then = vi.fn();
    whenPersonHere(then);
    vi.advanceTimersByTime(PERSON_MS - 1);
    expect(then).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(then).toHaveBeenCalledTimes(1);
  });

  it("doesn't count time in a hidden tab", () => {
    const then = vi.fn();
    page.visibilityState = "hidden";
    whenPersonHere(then);
    vi.advanceTimersByTime(PERSON_MS * 5);
    expect(then).not.toHaveBeenCalled();
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(PERSON_MS);
    expect(then).toHaveBeenCalledTimes(1);
  });

  it("counts at the first touch, keeps the order, and runs at once after that", () => {
    const seen: string[] = [];
    whenPersonHere(() => seen.push("map"));
    whenPersonHere(() => seen.push("road"));
    win.dispatchEvent(trusted("pointerdown"));
    expect(seen).toEqual(["map", "road"]);
    whenPersonHere(() => seen.push("about"));
    expect(seen).toEqual(["map", "road", "about"]);
    vi.advanceTimersByTime(PERSON_MS * 2);
    expect(seen).toHaveLength(3);
  });

  it("ignores events a script made up", () => {
    const then = vi.fn();
    whenPersonHere(then);
    win.dispatchEvent(new Event("pointerdown"));
    expect(then).not.toHaveBeenCalled();
  });
});
