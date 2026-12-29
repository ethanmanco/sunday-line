import { describe as group, expect, it } from "vitest";
import { describe, pushText, type AppNotification } from "../../supabase/functions/_shared/notificationText";
import { deviceWords, feedbackPage, pageWords } from "../feedback";

group("what goes with feedback (plan 162)", () => {
  it("sends the kind of page and the road, never an address", () => {
    expect(feedbackPage("/")).toEqual({ page: "map" });
    expect(feedbackPage("/road/9d3b400f1450")).toEqual({ page: "road", road: "9d3b400f1450" });
    expect(feedbackPage("/road/not-an-id")).toEqual({ page: "road" });
    for (const [path, page] of [["/g/abc123?tab=spots", "group"], ["/j/secret-token", "join"], ["/messages/1234", "messages"], ["/u/ann", "profile"],
      ["/trip#knoxville-tn/asheville-nc/60", "trip"], ["/admin/stats", "other"]]) {
      expect(feedbackPage(path)).toEqual({ page });
      expect(page).toMatch(/^[a-z]{1,20}$/); // what the database accepts
    }
  });
  it("reads as words", () => {
    expect(pageWords("road")).toBe("a road page");
    expect(pageWords("other")).toBe("another page");
    expect(pageWords(null)).toBe("another page");
  });
  it("names the device and browser", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
    expect(deviceWords(iphone, 5, false)).toBe("iPhone, Safari 26");
    // An app on the Home Screen leaves the browser's name out.
    expect(deviceWords("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", 5, true)).toBe("iPhone, installed app");
    expect(deviceWords("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0", 0, false)).toBe("Windows, Firefox 146");
    expect(deviceWords("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0", 0, false)).toBe("Windows, Edge 143");
    expect(deviceWords("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36", 5, true)).toBe("Android phone, Chrome 143, installed app");
    expect(deviceWords("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15", 5, false)).toBe("iPad, Safari 26");
    expect(deviceWords("", 0, false)).toBe("Unknown device");
  });
});

group("the admin's notification for it", () => {
  const row = (kind: string, title: string, actor: AppNotification["actor"]): AppNotification => ({
    id: "1", kind: "admin_feedback", actor_id: null, group_id: null, event_id: null, spot_id: null, conversation_id: null, road_id: null,
    title, detail: { kind }, created_at: "2026-12-25T00:00:00Z", read_at: null, actor, group: null,
  });
  const name = () => "a road";
  it("says what kind, who, and the start of it", () => {
    const n = row("bug", "The map went blank", { username: "ann", display_name: "Ann" });
    expect(describe(n, name)).toEqual({ text: "Bug report from Ann: The map went blank", href: "/admin/stats#feedback" });
    expect(pushText(n, name)).toEqual({ title: "Bug report from Ann", body: "The map went blank" });
  });
  it("copes with someone signed out, and a long one", () => {
    expect(pushText(row("idea", "x".repeat(200), null), name)).toEqual({ title: "Idea from a visitor", body: `${"x".repeat(139)}…` });
    expect(describe(row("other", "Hello", null), name).text).toBe("Feedback from a visitor: Hello");
  });
});
