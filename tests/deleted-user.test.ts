/**
 * @module tests/deleted-user
 *
 * Unit tests for the deleted-user helpers (`shared/users/deleted-user.ts`): the
 * label written in place of a deleted user's name and the status predicates that
 * decide who may not sign in.
 */
import { describe, it, expect } from "vitest";
import { DELETED_USER_LABEL, isBlockedStatus, isDeletedUser } from "@shared/users/deleted-user";

describe("deleted-user helpers", () => {
  it("the label is exactly the approved wording", () => {
    expect(DELETED_USER_LABEL).toBe("Удалённый пользователь");
  });

  it("isBlockedStatus: only inactive and deleted are blocked", () => {
    expect(["pending", "active", "inactive", "deleted"].map(isBlockedStatus)).toEqual([false, false, true, true]);
  });

  it("isDeletedUser looks at the status only", () => {
    expect(isDeletedUser({ status: "deleted" })).toBe(true);
    expect(isDeletedUser({ status: "inactive" })).toBe(false);
    expect(isDeletedUser({ status: "active" })).toBe(false);
  });
});
