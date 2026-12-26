/**
 * @module features/tests/list/tests-list.types
 * @description Shared types for the explorer-tree tests list page (PRD-7 §5.5,
 * wireframe `docs/wireframes/approved/prd7-tests-list.html`).
 *
 * The page renders tests grouped into folders with a flat row stream produced
 * by {@link buildTreeRows}. Search mode collapses the tree into a plain list
 * with breadcrumb per row (state `s-search`).
 */

import type { TestMode } from "../editor/test-editor.types";

export type TestListStatus = "draft" | "published" | "archived";

export type TestListMode = TestMode;

export type TestListFlowMode =
  | "linear_flat"
  | "linear_by_topics"
  | "router_by_topics";

/**
 * Flat record describing one row of the test list. Derived from
 * `GET /api/tests` (which itself returns `TestWithSections[]`) — we keep this
 * type independent so the list page does not depend on the heavy
 * `TestWithSections` shape.
 */
export type TestListEntry = {
  id: string;
  title: string;
  status: TestListStatus;
  mode: TestListMode;
  flowMode: TestListFlowMode;
  folderId: string | null;
  /** Test owner (PRD-13). `ownerName` is resolved server-side for display. */
  ownerId: string | null;
  ownerName: string | null;
  /** Different topics and delivered questions, scenario items included: counted by the server. */
  topicCount: number;
  questionCount: number;
  assignmentCount: number;
  /** Used for the `updated_desc` / `created_desc` sort options. */
  updatedAt?: string | Date | null;
  createdAt?: string | Date | null;
  /** PRD-15 FR-12: publication state for the "Есть изменения" badge / action. */
  publicationState?: "draft" | "published" | "published_with_changes" | "archived";
  /**
   * PRD-22 (plan Э6): content pages bound to a variant the test's design template
   * no longer declares. They still render — through a substitute — so nothing in
   * the run says so; the list is where the author learns a decision is pending.
   */
  unmappedPageCount?: number;
  /** PRD-52 FR-32: открытых комментариев рецензентов у этого теста. */
  openReviewComments?: number;
  /**
   * May the reader assign THIS test (object-level scope, not the role's capability).
   * The server decides; absence means «an older answer», which keeps the action.
   */
  canAssign?: boolean;
  /**
   * May the reader work on THIS test as an author (edit, debug run, publish, export,
   * delete)? The role opens those actions in principle, the test decides. The server
   * decides; absence means «an older answer», which keeps the actions.
   */
  canEdit?: boolean;
  /**
   * May the reader open the review window of THIS test (PRD-52)? True for everyone who
   * may also edit, so the row offers «Рецензировать» only when `canReview && !canEdit`.
   */
  canReview?: boolean;
  /**
   * May the reader delete, archive or restore THIS test? The owner of the test, the owner of a
   * folder above it, an administrator (role-model 6.1) — not an `edit` grantee. Comes from the
   * server's `canDeleteTest`: ownership alone is not enough to tell, a folder owner may delete too.
   * Absence means «an older answer» and keeps the actions, like `canEdit`; the server still checks.
   */
  canDelete?: boolean;
};

export type FolderEntry = {
  id: string;
  name: string;
  parentId: string | null;
  /**
   * Folder access inheritance: may the reader change the folder (rename, delete,
   * put tests in)? Absent means «an older answer» and keeps the actions.
   */
  canEdit?: boolean;
  /** May the reader manage the folder's grants (owner or administrator)? Absent = yes. */
  canManageAccess?: boolean;
  /** `transit`: shown only as the path to an accessible test. */
  visibility?: "direct" | "transit";
  /**
   * Folder owner (`test_folders.owner_id`, 2.58.0). Drives the «Мои» / «Доступные»
   * scope of the list filter for folders. NULL = legacy folder without an owner;
   * absent = the caller did not pass it.
   */
  ownerId?: string | null;
};

/**
 * Ownership scope of the list filter applied to FOLDERS (the «Область» condition).
 * `mine` keeps the reader's own folders, `accessible` keeps folders of other owners;
 * a folder outside the scope stays only as the path to visible content below it.
 */
export type FolderScope = { kind: "mine" | "accessible"; userId: string };

/** Row produced by the tree builder. The page renders these in order. */
export type TreeRow =
  | { kind: "root"; testsCount: number }
  | {
      kind: "folder";
      id: string;
      name: string;
      depth: number;
      parentId: string | null;
      testsCount: number;
      expanded: boolean;
    }
  | {
      kind: "test";
      id: string;
      entry: TestListEntry;
      depth: number;
      parentId: string | null;
    };

/** Row produced by {@link buildSearchRows}. */
export type SearchRow = {
  kind: "search-result";
  id: string;
  entry: TestListEntry;
  /** Breadcrumb shown under the test name; `null` for root-level tests. */
  folderName: string | null;
};

export type SortKey = "created_desc" | "updated_desc" | "title_asc";
