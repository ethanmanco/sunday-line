import { describe as group, expect, it } from "vitest";
import { describe, pushText, type AppNotification } from "../../supabase/functions/_shared/notificationText";
import { VISIT_SOURCES } from "../viewCount";

const row = (detail: AppNotification["detail"]): AppNotification => ({
  id: "1", kind: "admin_traffic", actor_id: null, group_id: null, event_id: null, spot_id: null, conversation_id: null, road_id: null,
  title: null, detail, created_at: "2026-12-26T00:00:00Z", read_at: null, actor: null, group: null,
});
const name = () => "a road";

group("the admin's busy site alert (plan 166)", () => {
  it("says how many, since when, what's usual and where from", () => {
    const n = row({ count: 1247, usual: 12, since: "8 PM", from: "reddit", from_visits: 310 });
    expect(pushText(n, name)).toEqual({ title: "The site is busy: 1,247 visits since 8 PM", body: "Usually about 12 an hour. 310 came from Reddit." });
    expect(describe(n, name)).toEqual({ text: "The site is busy: 1,247 visits since 8 PM. Usually about 12 an hour. 310 came from Reddit.", href: "/admin/stats" });
  });
  it("leaves out where from when it isn't known", () => {
    expect(pushText(row({ count: 30, usual: 0, since: "12 AM", from: null, from_visits: null }), name).body).toBe("Usually less than 1 an hour.");
    expect(pushText(row({ count: 30, usual: 1, since: "12 AM", from: "direct" }), name).body).toBe("Usually about 1 an hour.");
  });
  it("has words for every source the counter knows but typed in", () => {
    for (const from of VISIT_SOURCES) {
      const said = pushText(row({ count: 30, usual: 3, since: "9 AM", from, from_visits: 9 }), name).body.includes("9 came from");
      expect(said, from).toBe(from !== "direct");
    }
  });
});
