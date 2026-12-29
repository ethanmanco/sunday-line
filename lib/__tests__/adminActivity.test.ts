import { describe as group, expect, it } from "vitest";
import { describe, pushText, type AppNotification } from "../../supabase/functions/_shared/notificationText";

const row = (detail: AppNotification["detail"]): AppNotification => ({
  id: "1", kind: "admin_activity", actor_id: null, group_id: null, event_id: null, spot_id: null, conversation_id: null, road_id: null,
  title: null, detail, created_at: "2026-12-22T00:00:00Z", read_at: null, actor: null, group: null,
});
const name = () => "a road";

group("the admin's counts (plan 91)", () => {
  it("says how many are new and how many in all", () => {
    expect(describe(row({ what: "member", count: 3, total: 1280 }), name)).toEqual({ text: "3 new members, 1,280 in all", href: "/admin/stats" });
    expect(pushText(row({ what: "vehicle", count: 1, total: 12 }), name)).toEqual({ title: "1 new car or bike", body: "12 in all" });
  });
  it("copes with a kind of thing it doesn't know", () => {
    expect(describe(row({ what: "other", count: 2 }), name).text).toBe("2 new additions, 2 in all");
  });
});
