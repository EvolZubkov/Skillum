/**
 * @module shared/users/deleted-user
 *
 * The deleted-user contract shared by server and client (spec
 * docs/specs/2026-12-23-user-deletion-design.md). A deleted account stays in
 * `users` as an anonymized row with status `deleted`, so history keeps pointing
 * at a person; its `name` is replaced by {@link DELETED_USER_LABEL}, which is
 * what every screen that prints an author, owner or participant then shows.
 *
 * The predicates here are for LOGIC only (hide from lists, refuse sign-in); the
 * label is read from the row itself, not computed on display.
 */

/** The exact text printed in place of a deleted user's name. */
export const DELETED_USER_LABEL = "Удалённый пользователь";

/**
 * Whether the account was deleted.
 *
 * @param user any object carrying the account status
 * @returns `true` for status `deleted`
 */
export function isDeletedUser(user: { status: string }): boolean {
  return user.status === "deleted";
}

/**
 * Whether an account with this status may not sign in or keep a session:
 * a deactivated (`inactive`) or a deleted account.
 *
 * @param status the `users.status` value
 * @returns `true` for `inactive` and `deleted`
 */
export function isBlockedStatus(status: string): boolean {
  return status === "inactive" || status === "deleted";
}
