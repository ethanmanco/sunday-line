/**
 * The words the database uses for errors the app explains in its own way.
 * They come from `raise exception` and check constraints in supabase/migrations,
 * so if a migration rewords one, change it here (lib/__tests__/dbErrors.test.ts
 * holds the current wording).
 */
export const SAYS = {
  /** "Limit of 500 spots reached.", "Limit: 30 road photos a day." */
  limit: "Limit",
  /** request_road_score: "That's 20 score requests today. Try again tomorrow." */
  scoreRequests: "20 score",
  /** create_invite: "Too many open invite links. Revoke some first." */
  inviteLinks: "Too many",
  /** Moving a spot between private and public groups. */
  privateGroup: "private",
  /** join_group and redeem_invite, for someone a manager removed. */
  removed: "You were removed",
  /** create_group: "You can organize up to 20 groups." */
  groupCap: "20 groups",
  /** The spots line check constraint (spots_line_check). */
  spotLine: "line",
  /** The spots description check constraint. */
  spotNotes: "description",
  /** Username and bio check constraints on profiles. */
  usernameReserved: "reserved",
  usernameNotAllowed: "not_allowed",
  bio: "bio",
} as const;

export type DbSays = keyof typeof SAYS;

type DbError = { message?: string | null } | null | undefined;

/** Whether a database error is the one named (by the database's own wording). */
export function dbSays(error: DbError, what: DbSays): boolean {
  return !!error?.message?.includes(SAYS[what]);
}

export const REMOVED_TEXT = "You were removed from this group. Ask one of its managers to invite you.";

export const SCORE_LIMIT_TEXT = "That's 20 score requests today. Try again tomorrow.";
