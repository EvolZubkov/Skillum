/**
 * @module server/storage/user-deletion-repository
 * @description Deleting a user in place (design docs/specs/2026-12-23-user-deletion-design.md,
 * section 5). One transaction walks `USER_REFERENCES` by kind instead of listing the tables a
 * second time: ownership goes to the successor, access rows are removed, personal data is
 * erased, history is kept. The `users` row stays as an anonymized person with status
 * `deleted`, unless nothing in the history refers to it — then it is removed outright.
 */
import { sql, type SQL } from "drizzle-orm";

import { db } from "../db";
import { DELETED_USER_LABEL } from "@shared/users/deleted-user";
import { USER_REFERENCES, type UserReference } from "../services/user-deletion/references";

/** What a deletion touches, grouped the way the deletion dialog shows it. */
export interface UserDeletionCounts {
  ownership: { tests: number; topics: number; testFolders: number; media: number };
  /** `links` — personal assignment links; `resetTokens` are internal and not shown in the dialog. */
  access: {
    roles: number;
    contentGrants: number;
    topicGrants: number;
    links: number;
    resetTokens: number;
    savedFilters: number;
  };
  /** `records` — every other history reference: created, published, commented, granted... */
  history: { attempts: number; scormAttempts: number; groups: number; assignments: number; records: number };
}

/** Options of {@link UserDeletionRepository.deleteUserAnonymized}. */
export interface DeleteUserOptions {
  /** Who receives what the user owns; `null` only when the user owns nothing. */
  successorId: string | null;
  /** The deletion time, set by the application (the DB server may live in another zone). */
  now: Date;
}

/** Result of a deletion. */
export interface DeleteUserResult {
  /** The counts as they stood before the deletion. */
  counts: UserDeletionCounts;
  /** `true` when nothing referred to the user and the row was removed outright. */
  removedRow: boolean;
}

type Executor = Pick<typeof db, "execute">;

const OWNERSHIP_BUCKET: Record<string, keyof UserDeletionCounts["ownership"]> = {
  tests: "tests",
  topics: "topics",
  test_folders: "testFolders",
  media_assets: "media",
};

/** Which history references get a line of their own in the dialog; the rest are `records`. */
const HISTORY_BUCKET: Record<string, keyof UserDeletionCounts["history"]> = {
  "attempts.user_id": "attempts",
  "scorm_attempts.user_id": "scormAttempts",
  "user_groups.user_id": "groups",
  "test_assignments.user_id": "assignments",
};

/** `null`: cleared rather than removed and not shown in the dialog (the scenario autosave). */
const ACCESS_BUCKET: Record<string, keyof UserDeletionCounts["access"] | null> = {
  user_roles: "roles",
  test_access_grants: "contentGrants",
  test_folder_access_grants: "contentGrants",
  topic_access_grants: "topicGrants",
  assignment_access_tokens: "links",
  password_reset_tokens: "resetTokens",
  saved_list_filters: "savedFilters",
  analytics_slices: "savedFilters",
  scenario_drafts: null,
};

/** Columns of the scenario autosave cleared together with `autosave_by`. */
const AUTOSAVE_COLUMNS = ["autosave", "autosave_by", "autosave_at"] as const;

/** References from OTHER rows to the user (fields of the user's own rows excluded). */
const referencesOf = (kind: UserReference["kind"]) => USER_REFERENCES.filter((r) => r.kind === kind && !r.of);

/**
 * The value a personal field gets when erased: the label where a name is printed, an
 * impersonal mark for the LMS id (it keeps the passage's participant distinct in counts that
 * group by it), `NULL` elsewhere.
 */
function erasedValue(ref: UserReference, userId: string): SQL {
  if (ref.column === "name" || ref.column === "lms_user_name") return sql`${DELETED_USER_LABEL}`;
  if (ref.column === "lms_user_id") return sql`${`deleted:${userId}`}`;
  return sql`NULL`;
}

async function countWhere(ex: Executor, table: string, column: string, userId: string): Promise<number> {
  const result = await ex.execute(
    sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE ${sql.identifier(column)} = ${userId}`,
  );
  const rows = (result as unknown as { rows: Array<{ n: number | string }> }).rows;
  return Number(rows[0]?.n ?? 0);
}

async function countsOf(ex: Executor, userId: string): Promise<UserDeletionCounts> {
  const counts: UserDeletionCounts = {
    ownership: { tests: 0, topics: 0, testFolders: 0, media: 0 },
    access: { roles: 0, contentGrants: 0, topicGrants: 0, links: 0, resetTokens: 0, savedFilters: 0 },
    history: { attempts: 0, scormAttempts: 0, groups: 0, assignments: 0, records: 0 },
  };
  for (const r of referencesOf("ownership")) {
    const bucket = OWNERSHIP_BUCKET[r.table];
    if (!bucket) throw new Error(`user deletion: no ownership bucket for ${r.table}.${r.column}`);
    counts.ownership[bucket] += await countWhere(ex, r.table, r.column, userId);
  }
  for (const r of referencesOf("access")) {
    if (!(r.table in ACCESS_BUCKET)) throw new Error(`user deletion: no access bucket for ${r.table}.${r.column}`);
    const bucket = ACCESS_BUCKET[r.table];
    if (bucket) counts.access[bucket] += await countWhere(ex, r.table, r.column, userId);
  }
  for (const r of referencesOf("history")) {
    counts.history[HISTORY_BUCKET[`${r.table}.${r.column}`] ?? "records"] += await countWhere(ex, r.table, r.column, userId);
  }
  return counts;
}

const totalOf = (group: Record<string, number>) => Object.values(group).reduce((a, b) => a + b, 0);

export class UserDeletionRepository {
  /**
   * What deleting the user would touch.
   *
   * @param userId the user to delete
   * @returns counts by kind
   */
  async getUserDeletionCounts(userId: string): Promise<UserDeletionCounts> {
    return countsOf(db, userId);
  }

  /**
   * Delete the user in one transaction: hand ownership to the successor, remove access, erase
   * personal data, mark the row `deleted` — or remove it when no history refers to it.
   *
   * @param userId the user to delete
   * @param opts successor and deletion time
   * @returns the counts before the deletion and whether the row was removed
   * @throws Error when the user owns something and no successor is given
   */
  async deleteUserAnonymized(userId: string, opts: DeleteUserOptions): Promise<DeleteUserResult> {
    return db.transaction(async (tx) => {
      const counts = await countsOf(tx, userId);

      if (totalOf(counts.ownership) > 0) {
        if (!opts.successorId) throw new Error("user deletion: the user owns content, a successor is required");
        for (const r of referencesOf("ownership")) {
          await tx.execute(sql`UPDATE ${sql.identifier(r.table)} SET ${sql.identifier(r.column)} = ${opts.successorId}
            WHERE ${sql.identifier(r.column)} = ${userId}`);
        }
      }

      for (const r of referencesOf("access")) {
        if (r.table === "scenario_drafts") {
          const sets = sql.join(AUTOSAVE_COLUMNS.map((c) => sql`${sql.identifier(c)} = NULL`), sql`, `);
          await tx.execute(sql`UPDATE ${sql.identifier(r.table)} SET ${sets} WHERE ${sql.identifier(r.column)} = ${userId}`);
        } else {
          await tx.execute(sql`DELETE FROM ${sql.identifier(r.table)} WHERE ${sql.identifier(r.column)} = ${userId}`);
        }
      }

      // Personal fields, one UPDATE per (table, row selector).
      const groups = new Map<string, UserReference[]>();
      for (const r of USER_REFERENCES) {
        if (r.kind !== "pii" || !r.of) continue;
        const key = `${r.table}\u0000${r.of}`;
        groups.set(key, [...(groups.get(key) ?? []), r]);
      }
      for (const refs of groups.values()) {
        const { table, of } = refs[0];
        const sets = refs.map((r) => sql`${sql.identifier(r.column)} = ${erasedValue(r, userId)}`);
        if (table === "users") sets.push(sql`"status" = 'deleted'`, sql`"deleted_at" = ${opts.now.toISOString()}::timestamp`);
        await tx.execute(sql`UPDATE ${sql.identifier(table)} SET ${sql.join(sets, sql`, `)}
          WHERE ${sql.identifier(of!)} = ${userId}`);
      }

      const keptBy = totalOf(counts.history);
      if (keptBy === 0) {
        await tx.execute(sql`DELETE FROM "users" WHERE "id" = ${userId}`);
      }
      return { counts, removedRow: keptBy === 0 };
    });
  }
}
