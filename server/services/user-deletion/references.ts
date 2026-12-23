/**
 * @module server/services/user-deletion/references
 *
 * Every column of the schema that refers to a user, classified by what deleting
 * that user does to it (design section 5,
 * docs/specs/2026-12-23-user-deletion-design.md):
 *
 * - `pii` — personal data, erased (on the `users` row and on the deleted user's
 *   own `scorm_attempts` rows);
 * - `ownership` — handed to the successor;
 * - `access` — the row is removed (roles, grants, tokens, personal settings);
 * - `history` — kept as is: the anonymized row still names the same person, so
 *   statistics and audit trails keep counting them.
 *
 * Names are SQL names. The list is guarded by
 * `tests/user-deletion-references.test.ts`: a new user-referencing column
 * without a kind fails it, so the deletion never silently leaves a name or a
 * dangling reference behind.
 */

/** What deleting a user does to a column that refers to them. */
export type UserRefKind = "pii" | "ownership" | "access" | "history";

/** One classified column. */
export interface UserReference {
  /** SQL table name. */
  readonly table: string;
  /** SQL column name. */
  readonly column: string;
  /** What the deletion does to it. */
  readonly kind: UserRefKind;
  /**
   * Set when the column is a FIELD of rows that belong to the user rather than a
   * reference to them: names the column that picks those rows (`id` for the
   * `users` row itself, `user_id` for the user's own LMS passages). Such entries
   * never count as a reference that keeps the row alive.
   */
  readonly of?: string;
}

const ref = (table: string, column: string, kind: UserRefKind, of?: string): UserReference =>
  of ? { table, column, kind, of } : { table, column, kind };

/** The classified list; order follows design section 5. */
export const USER_REFERENCES: ReadonlyArray<UserReference> = [
  // Personal data of the account itself.
  ref("users", "email", "pii", "id"),
  ref("users", "email_hash", "pii", "id"),
  ref("users", "password_hash", "pii", "id"),
  ref("users", "name", "pii", "id"),
  ref("users", "external_key", "pii", "id"),
  ref("users", "lms_learner_id", "pii", "id"),
  ref("users", "expires_at", "pii", "id"),
  // Personal data the LMS sent with the deleted user's own passages.
  ref("scorm_attempts", "lms_user_id", "pii", "user_id"),
  ref("scorm_attempts", "lms_user_name", "pii", "user_id"),
  ref("scorm_attempts", "lms_user_email", "pii", "user_id"),
  ref("scorm_attempts", "lms_user_org", "pii", "user_id"),
  ref("scorm_attempts", "lms_user_unit", "pii", "user_id"),
  ref("scorm_attempts", "lms_user_position", "pii", "user_id"),

  // Ownership, handed to the successor.
  ref("tests", "owner_id", "ownership"),
  ref("topics", "owner_id", "ownership"),
  ref("test_folders", "owner_id", "ownership"),
  ref("media_assets", "owner_id", "ownership"),

  // Access, removed.
  ref("user_roles", "user_id", "access"),
  ref("test_access_grants", "user_id", "access"),
  ref("test_folder_access_grants", "user_id", "access"),
  ref("topic_access_grants", "grantee_id", "access"),
  ref("assignment_access_tokens", "user_id", "access"),
  ref("password_reset_tokens", "user_id", "access"),
  ref("scenario_drafts", "autosave_by", "access"),
  ref("saved_list_filters", "created_by", "access"),
  ref("analytics_slices", "created_by", "access"),

  // History, kept.
  ref("attempts", "user_id", "history"),
  ref("user_groups", "user_id", "history"),
  ref("test_assignments", "user_id", "history"),
  ref("scorm_attempts", "user_id", "history"),
  ref("lms_import_batch_users", "user_id", "history"),
  ref("test_review_comments", "author_id", "history"),
  ref("test_review_comments", "resolved_by", "history"),
  ref("test_review_approvals", "reviewer_id", "history"),
  ref("test_snapshots", "published_by", "history"),
  ref("scenario_drafts", "saved_by", "history"),
  ref("test_assignments", "assigned_by", "history"),
  ref("lms_import_batches", "imported_by", "history"),
  ref("user_roles", "granted_by", "history"),
  ref("test_access_grants", "granted_by", "history"),
  ref("test_folder_access_grants", "granted_by", "history"),
  ref("topic_access_grants", "granted_by", "history"),
  ref("users", "created_by", "history"),
  ref("users", "organization", "history", "id"),
  ref("users", "unit", "history", "id"),
  ref("users", "position", "history", "id"),
  ref("folders", "created_by", "history"),
  ref("groups", "created_by", "history"),
  ref("questions", "created_by", "history"),
  ref("topics", "created_by", "history"),
  ref("test_folders", "created_by", "history"),
  ref("scorm_packages", "created_by", "history"),
  ref("test_public_links", "created_by", "history"),
];

/**
 * The columns of one kind.
 *
 * @param kind the kind to select
 * @returns the classified columns of that kind, in list order
 */
export function referencesOfKind(kind: UserRefKind): UserReference[] {
  return USER_REFERENCES.filter((r) => r.kind === kind);
}
