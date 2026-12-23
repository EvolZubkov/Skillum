/**
 * @module server/services/user-deletion
 * @description Deleting a user by the superadmin (design docs/specs/2026-12-23-user-deletion-design.md,
 * sections 6-8): what the deletion would touch, whom it may not touch, who may receive what the
 * user owns, the typed confirmation, and the end of the deleted user's sessions. The transaction
 * itself lives in the storage (`deleteUserAnonymized`); this module decides whether it may run.
 */
import type { Store, SessionData } from "express-session";

import { storage } from "../../storage";
import { getEffectiveRoles, isSuperadmin } from "../access";
import { mayHoldContentAccess } from "@shared/access";
import { isDeletedUser } from "@shared/users/deleted-user";
import type { User } from "@shared/schema";
import type { UserDeletionCounts } from "../../storage/user-deletion-repository";

/**
 * Why an account may not be deleted: it is the deleter's own, or a configuration superadmin
 * (its account is provisioned again at startup). The design also named a stored «Суперпользователь»
 * role; no such role exists — the superadmin is configuration-only — so the two remaining
 * reasons cover it.
 */
export type DeletionBlocker = "self" | "configSuperadmin";

/** A person as the deletion dialog names them. */
export interface PersonRef {
  id: string;
  name: string | null;
  email: string | null;
}

/** What the dialog shows before the deletion. */
export interface DeletionPreview {
  user: PersonRef;
  counts: UserDeletionCounts;
  blocker: DeletionBlocker | null;
  /** Who may receive what the user owns; empty when the user owns nothing. */
  successors: PersonRef[];
  /** The deleter when they are an eligible successor; `null` when no successor is needed. */
  defaultSuccessorId: string | null;
}

/** Body of `DELETE /api/users/:id`. */
export interface DeletionRequest {
  successorId?: string | null;
  confirm?: string;
}

/** Error codes and the HTTP status each maps to. */
const STATUS = { not_found: 404, blocked: 409, confirm_mismatch: 400, bad_successor: 400 } as const;

/** A refusal of the deletion; nothing was changed. */
export class UserDeletionError extends Error {
  readonly status: number;

  /**
   * @param code what went wrong
   * @param blocker the reason, for `blocked`
   */
  constructor(readonly code: keyof typeof STATUS, readonly blocker: DeletionBlocker | null = null) {
    super(`user deletion refused: ${code}${blocker ? ` (${blocker})` : ""}`);
    this.status = STATUS[code];
  }
}

const personOf = (user: Pick<User, "id" | "name" | "email">): PersonRef => ({
  id: user.id,
  name: user.name,
  email: user.email,
});

const ownsSomething = (counts: UserDeletionCounts) => Object.values(counts.ownership).some((n) => n > 0);

async function loadTarget(targetId: string): Promise<User> {
  const user = await storage.getUser(targetId);
  if (!user || isDeletedUser(user)) throw new UserDeletionError("not_found");
  return user;
}

function blockerOf(actorId: string, target: User): DeletionBlocker | null {
  if (target.id === actorId) return "self";
  if (isSuperadmin(target)) return "configSuperadmin";
  return null;
}

/** Active, internal, holding an administrative role, and not the user being deleted. */
async function eligibleSuccessors(targetId: string): Promise<User[]> {
  const people = (await storage.getUsers()).filter(
    (u) => u.id !== targetId && u.status === "active" && !u.isExternal,
  );
  const roles = await Promise.all(people.map((u) => getEffectiveRoles(u)));
  return people.filter((u, i) => mayHoldContentAccess(roles[i], u.isExternal));
}

/** The typed confirmation: the email, trimmed and case-insensitive; the exact name without one. */
function confirms(target: User, typed: unknown): boolean {
  const value = typeof typed === "string" ? typed.trim() : "";
  if (value === "") return false;
  if (target.email) return value.toLowerCase() === target.email.trim().toLowerCase();
  return value === (target.name ?? "").trim();
}

/**
 * What deleting the user would touch, and whether it may happen.
 *
 * @param actorId the superadmin asking
 * @param targetId the user to delete
 * @returns the preview for the dialog
 * @throws UserDeletionError `not_found` for a missing or already deleted user
 */
export async function buildDeletionPreview(actorId: string, targetId: string): Promise<DeletionPreview> {
  const target = await loadTarget(targetId);
  const counts = await storage.getUserDeletionCounts(target.id);
  const blocker = blockerOf(actorId, target);
  const successors = ownsSomething(counts) && !blocker ? await eligibleSuccessors(target.id) : [];
  return {
    user: personOf(target),
    counts,
    blocker,
    successors: successors.map(personOf),
    defaultSuccessorId: successors.some((u) => u.id === actorId) ? actorId : null,
  };
}

/**
 * Delete the user: check the guards, the confirmation and the successor, then run the
 * transaction.
 *
 * @param actorId the superadmin deleting
 * @param targetId the user to delete
 * @param body successor and typed confirmation
 * @param now the deletion time, set by the application
 * @returns the counts as they stood before, and the successor actually used
 * @throws UserDeletionError when any check fails; nothing is changed then
 */
export async function performUserDeletion(
  actorId: string,
  targetId: string,
  body: DeletionRequest,
  now: Date = new Date(),
): Promise<{ counts: UserDeletionCounts; successorId: string | null }> {
  const target = await loadTarget(targetId);
  const blocker = blockerOf(actorId, target);
  if (blocker) throw new UserDeletionError("blocked", blocker);
  if (!confirms(target, body.confirm)) throw new UserDeletionError("confirm_mismatch");

  const counts = await storage.getUserDeletionCounts(target.id);
  let successorId: string | null = null;
  if (ownsSomething(counts)) {
    successorId = body.successorId || actorId;
    const eligible = await eligibleSuccessors(target.id);
    if (!eligible.some((u) => u.id === successorId)) throw new UserDeletionError("bad_successor");
  }

  const result = await storage.deleteUserAnonymized(target.id, { successorId, now });
  return { counts: result.counts, successorId };
}

/**
 * End every session of the user, so a deleted account signed in elsewhere stops working at
 * once: routes behind the plain `requireAuth` check only that a session exists.
 *
 * @param store the session store (`req.sessionStore`)
 * @param userId whose sessions to end
 * @returns how many sessions were ended; `0` when the store cannot list sessions
 */
export async function destroyUserSessions(store: Store, userId: string): Promise<number> {
  if (!store.all) return 0;
  const all = await new Promise<Record<string, SessionData> | SessionData[]>((resolve, reject) =>
    store.all!((error, sessions) => (error ? reject(error) : resolve((sessions ?? {}) as never))),
  );
  const entries = Array.isArray(all)
    ? all.map((s) => [(s as SessionData & { id?: string }).id ?? "", s] as const)
    : Object.entries(all);
  const ids = entries.filter(([id, s]) => id && s?.userId === userId).map(([id]) => id);
  await Promise.all(
    ids.map((id) => new Promise<void>((resolve, reject) => store.destroy(id, (e) => (e ? reject(e) : resolve())))),
  );
  return ids.length;
}
