import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dbSays, SAYS } from "../dbErrors";

// Every migration, as one text, to check the app still matches the database's wording.
const dir = join(__dirname, "..", "..", "supabase", "migrations");
const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");

describe("dbSays", () => {
  it("matches the database's own messages", () => {
    expect(dbSays({ message: "Limit of 500 spots reached." }, "limit")).toBe(true);
    expect(dbSays({ message: "That's 20 score requests today. Try again tomorrow." }, "scoreRequests")).toBe(true);
    expect(dbSays({ message: "Too many open invite links. Revoke some first." }, "inviteLinks")).toBe(true);
    expect(dbSays({ message: "You can organize up to 20 groups." }, "groupCap")).toBe(true);
    expect(dbSays({ message: 'new row for relation "spots" violates check constraint "spots_line_check"' }, "spotLine")).toBe(true);
  });
  it("is false for other errors and for no error", () => {
    expect(dbSays({ message: "Failed to fetch" }, "limit")).toBe(false);
    expect(dbSays(null, "limit")).toBe(false);
    expect(dbSays({ message: null }, "limit")).toBe(false);
  });
  it("still finds each wording in the migrations", () => {
    const raised: (keyof typeof SAYS)[] = ["limit", "scoreRequests", "inviteLinks", "privateGroup", "groupCap", "removed"];
    for (const k of raised) expect(sql, k).toMatch(new RegExp(`raise exception '[^\\n]*${SAYS[k]}`));
    expect(sql).toMatch(/line text check \(char_length\(line\)/);
    expect(sql).toMatch(/description text check \(char_length\(description\)/);
    expect(sql).toMatch(/bio text check/);
    expect(sql).toMatch(/constraint username_not_reserved/);
    expect(sql).toMatch(/constraint username_not_allowed/);
  });
});
