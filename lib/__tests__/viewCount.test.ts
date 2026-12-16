import { describe, expect, it } from "vitest";
import { analyticsUrl, pageForPath, SEEN_KEY, VISIT_SOURCES, visitorKind, visitSource } from "../viewCount";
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
    expect(analyticsUrl("https://sundayline.app/best-driving-roads/a/b")).toBe("https://sundayline.app/other");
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
