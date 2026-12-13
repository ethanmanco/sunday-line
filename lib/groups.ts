import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Group, GroupPermission, GroupRole } from "./supabase";

type Db = SupabaseClient<Database>;

/** Your place in one group. */
export interface Membership {
  role: GroupRole;
  permissions: GroupPermission[];
}

/** A group you're in, with your place in it. */
export type MyGroup = Group & Membership;

/** Organizers can do everything; moderators only what they were given. */
export function can(m: Membership | null | undefined, perm: GroupPermission): boolean {
  return !!m && (m.role === "organizer" || (m.role === "moderator" && m.permissions.includes(perm)));
}

/** Your place in one group, or null if you aren't in it (or it couldn't load). */
export async function myMembership(sb: Db, groupId: string, userId: string): Promise<Membership | null> {
  const { data } = await sb.from("group_members").select("role, permissions").eq("group_id", groupId).eq("user_id", userId).maybeSingle();
  return (data as Membership | null) ?? null;
}

/** Every group you're in, newest joined first (empty if they couldn't load). */
export async function myGroups(sb: Db, userId: string): Promise<MyGroup[] | null> {
  const { data, error } = await sb.from("group_members")
    .select("role, permissions, group:groups(*)")
    .eq("user_id", userId)
    .order("joined_at", { ascending: false });
  if (error) return null;
  const rows = (data as unknown as (Membership & { group: Group | null })[] | null) ?? [];
  return rows.flatMap((r) => (r.group ? [{ ...r.group, role: r.role, permissions: r.permissions }] : []));
}
