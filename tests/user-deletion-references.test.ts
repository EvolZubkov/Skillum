/**
 * @module tests/user-deletion-references
 *
 * Completeness guard of the user-deletion reference list (design section 5,
 * docs/specs/2026-12-23-user-deletion-design.md). Every column of
 * `shared/schema.ts` that points at a user must be classified in exactly one
 * kind of `USER_REFERENCES`; otherwise a new table would silently keep a
 * deleted user's name or a dangling reference.
 */
import { describe, it, expect } from "vitest";
import { is } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import * as schema from "@shared/schema";
import { USER_REFERENCES, referencesOfKind } from "../server/services/user-deletion/references";

const USER_COLUMN_NAME =
  /^(user_id|owner_id|grantee_id|reviewer_id|author_id|created_by|granted_by|assigned_by|imported_by|published_by|resolved_by|saved_by|autosave_by|lms_user_.+|lms_learner_id)$/;

/** Collects every `table.column` of the schema that references a user, by foreign key or by name. */
function userColumnsOfSchema(): { found: Set<string>; all: Set<string> } {
  const found = new Set<string>();
  const all = new Set<string>();
  for (const value of Object.values(schema)) {
    if (!is(value, PgTable)) continue;
    const config = getTableConfig(value);
    for (const column of config.columns) all.add(`${config.name}.${column.name}`);
    for (const column of config.columns) {
      if (USER_COLUMN_NAME.test(column.name)) found.add(`${config.name}.${column.name}`);
    }
    for (const fk of config.foreignKeys) {
      const ref = fk.reference();
      if (getTableConfig(ref.foreignTable).name !== "users") continue;
      for (const column of ref.columns) found.add(`${config.name}.${column.name}`);
    }
  }
  return { found, all };
}

describe("USER_REFERENCES completeness", () => {
  const { found, all } = userColumnsOfSchema();
  const listed = USER_REFERENCES.map((r) => `${r.table}.${r.column}`);

  it("every user-referencing column of the schema is classified", () => {
    const missing = [...found].filter((key) => !listed.includes(key)).sort();
    expect(missing, `unclassified user columns: ${missing.join(", ")}`).toEqual([]);
  });

  it("every listed column exists in the schema", () => {
    const unknown = listed.filter((key) => !all.has(key)).sort();
    expect(unknown, `listed but absent from the schema: ${unknown.join(", ")}`).toEqual([]);
  });

  it("no (table, column) pair is listed twice", () => {
    const twice = listed.filter((key, i) => listed.indexOf(key) !== i);
    expect(twice, `listed more than once: ${twice.join(", ")}`).toEqual([]);
  });

  it("ownership is exactly the four owner columns of design section 5", () => {
    expect(referencesOfKind("ownership").map((r) => `${r.table}.${r.column}`).sort()).toEqual([
      "media_assets.owner_id",
      "test_folders.owner_id",
      "tests.owner_id",
      "topics.owner_id",
    ]);
  });
});
