/**
 * @module features/sim-editor/recording/import-fragment
 * @description The fragment of the import window, plan of the recording import, stage И3, task Р21 (decision 3; cards
 * 19.24, 19.25, 19.28, 19.29, 19.43): what the window shows of a frame whose role is «Фрагмент на сцену». Pure: works
 * on the model and the session (`./import-session`).
 *
 * - **The frame of the fragment.** The one the author fitted — by the numbers, the handles in «Полный кадр» or the
 *   arrows — stands over the found one; the found one stays: «Вернуть найденную рамку» puts it back, the line under the
 *   numbers says where it came from (the recorder's window, the dimming, the difference, nothing found). A fitted frame
 *   is a role choice with its rectangle, so it goes to the analysis again: the drafts follow it.
 * - **The cut** (card 19.25): «Полный кадр» cancels it, «Вырезка» cuts again; while a cut is cancelled the summary
 *   names the row in the tone of a warning and the import waits.
 * - **The comparison with the scene** (card 19.28): the image of the scene beside the frame, the frame of the fragment
 *   on both, and whether the frame differs from the scene outside it.
 * - **Zones and places on the fragment** (task Р22, cards 19.24, 19.27, 19.29, 19.30): a zone or a place of a field
 *   the author drew inside the frame of the fragment comes onto the fragment, its numbers count from the corner of the
 *   fragment; moving the frame moves it along; narrowed so that it is left outside, it goes onto the scene under the
 *   fragment — «Зона вышла из фрагмента — будет на сцене».
 */
import { CELL, difference, type Difference, type Rect } from "./compare";
import type { AddedPlace, ImportModel, ImportSession } from "./import-session";
import { sceneImage } from "./import-target";
import { plural, type ImportPlan } from "./plan";
import type { FoundFrame, FrameRole, RoleChoice, SceneKey } from "./roles";

/** The words of the kinds of the recorder's windows (card 19.24). */
const WINDOW_WORD: Readonly<Record<string, string>> = { menu: "меню", popup: "всплывающее окно", dialog: "диалог" };

/** The image of the scene a fragment lies on: a frame of the recording, or the image of a scene of the scenario. */
export type FragmentBase =
  | { kind: "frame"; frame: number }
  | { kind: "existing"; url: string | undefined; size: { w: number; h: number } };

/** What the window shows of a fragment. */
export interface FragmentView {
  /** Its frame. */
  frame: number;
  /** The frame of the fragment in pixels of the frame: the fitted one, else the found one. */
  rect: Rect;
  /** The found frame. */
  found: FoundFrame;
  /** The author fitted the frame: «Вернуть найденную рамку» is there. */
  fitted: boolean;
  /** Where the found frame came from (cards 19.24, 19.29, 19.43). */
  foundText: string;
  /** Whether it is cut: «Вырезка» is on. */
  cut: boolean;
  /** The name of the scene it lies on. */
  scene: string;
  /** The image of that scene, for the comparison. */
  base: FragmentBase | null;
}

/** The fragment role of a frame, or null. */
function fragmentRole(m: ImportModel, frame: number): Extract<FrameRole, { kind: "fragment" }> | null {
  const r = m.analysis.roles.roles.get(frame);
  return r?.kind === "fragment" ? r : null;
}

/**
 * The line of where the found frame came from.
 *
 * @param found - The found frame.
 * @param scene - The name of the scene the fragment lies on.
 * @returns «По окну вида «меню», которое передал рекордер», «Отличие не найдено: поставьте рамку сами».
 */
export function foundText(found: FoundFrame, scene: string): string {
  switch (found.source) {
    case "window":
      return `По окну вида «${WINDOW_WORD[found.window ?? ""] ?? found.window ?? "окно"}», которое передал рекордер`;
    case "dim":
      return `Окно по затемнению: вокруг одной замкнутой рамки кадр — та же сцена «${scene}», только темнее; `
        + "затемнение в рамку не вошло";
    case "boundary":
      return `По замкнутой границе внутри отличия от изображения сцены «${scene}»`;
    case "wide":
      return "Рамка — вся область отличия: подгоните её по окну";
    case "difference": {
      const n = found.regions ?? 1;
      const what = n === 1 ? "изменилась одна область" : n === 0 ? "изменилось много мест" : `изменились области: ${n}`;
      return `По отличию от изображения сцены: ${what}`;
    }
    case "center":
      return "Отличие не найдено: поставьте рамку сами";
  }
}

/**
 * The fragment of a frame as the window shows it.
 *
 * @param m - The model.
 * @param plan - The plan.
 * @param s - The session.
 * @param frame - The frame.
 * @returns The view, or null when the frame is no fragment.
 */
export function fragmentView(m: ImportModel, plan: ImportPlan, s: ImportSession, frame: number): FragmentView | null {
  const r = fragmentRole(m, frame);
  if (!r) return null;
  const c = s.choices.get(frame);
  const own = c?.kind === "fragment" ? c : null;
  const rect = fragmentRect(m, s, frame)!;
  const scene = plan.sceneName(r.scene);
  let base: FragmentBase | null = null;
  if (r.scene.kind === "new") {
    const sc = m.analysis.roles.scenes[r.scene.index];
    if (sc) base = { kind: "frame", frame: sc.image };
  } else {
    const id = r.scene.key;
    const t = m.target;
    const v = t?.variants.find((x) => x.scenes.some((sc) => sc.id === id));
    const sc = v?.scenes.find((x) => x.id === id);
    const media = sc ? sceneImage(sc) : null;
    const k = v?.dpr ?? 1;
    if (v) {
      base = { kind: "existing", url: media ? t?.media.get(media) : undefined,
        size: { w: Math.round(v.screen.w * k), h: Math.round(v.screen.h * k) } };
    }
  }
  return {
    frame, rect: { ...rect }, found: r.found, fitted: !!own?.rect, foundText: foundText(r.found, scene),
    cut: !s.uncut.has(frame), scene, base,
  };
}

/** The key of the scene of a fragment role. */
function sceneKeyOf(m: ImportModel, r: Extract<FrameRole, { kind: "fragment" }>): SceneKey {
  return r.scene.kind === "new"
    ? { kind: "new", first: m.analysis.roles.scenes[r.scene.index].first }
    : { kind: "existing", key: r.scene.key };
}

/**
 * The frame of a fragment as it stands now. The session is ahead of the analysis while a new one runs: the rectangle
 * the author just set counts at once.
 *
 * @param m - The model.
 * @param s - The session; absent — the analysis alone (the import, which waits for the analysis).
 * @param frame - The frame of the fragment.
 * @returns The rectangle in pixels of the frame, or null when the frame is no fragment.
 */
export function fragmentRect(m: ImportModel, s: Pick<ImportSession, "choices"> | null, frame: number): Rect | null {
  const r = fragmentRole(m, frame);
  if (!r) return null;
  const c = s?.choices.get(frame);
  return c?.kind === "fragment" ? c.rect ?? r.found.rect : r.rect;
}

/**
 * The frame the analysis found for a fragment: where «Вернуть найденную рамку» puts it.
 *
 * @param m - The model.
 * @param frame - The frame of the fragment.
 * @returns The rectangle, or null when the frame is no fragment.
 */
export function fragmentFound(m: ImportModel, frame: number): Rect | null {
  const r = fragmentRole(m, frame);
  return r ? { ...r.found.rect } : null;
}

/** Whether a rectangle lies wholly inside another one. */
export function inside(r: Rect, box: Rect): boolean {
  return r.x >= box.x && r.y >= box.y && r.x + r.w <= box.x + box.w && r.y + r.h <= box.y + box.h;
}

/**
 * Where a place the author drew lies: its row, or — drawn on a fragment and left outside its frame — the scene under
 * the fragment (cards 19.24, 19.27).
 *
 * @param m - The model.
 * @param s - The session; absent — the analysis alone.
 * @param p - The place.
 * @returns The stable key of the surface: `element:5`, `scene@2`, `existing:<id>`, `visit:7`.
 */
export function placeSurface(
  m: ImportModel,
  s: Pick<ImportSession, "choices"> | null,
  p: Pick<AddedPlace, "owner" | "rect">,
): string {
  if (!p.owner.startsWith("element:")) return p.owner;
  const frame = Number(p.owner.slice(8));
  const rect = fragmentRect(m, s, frame);
  const r = fragmentRole(m, frame);
  if (!rect || !r || inside(p.rect, rect)) return p.owner;
  return r.scene.kind === "new" ? `scene@${m.analysis.roles.scenes[r.scene.index].first}` : `existing:${r.scene.key}`;
}

/**
 * The places the author drew on a fragment that its frame left outside: they go onto the scene (card 19.24).
 *
 * @param m - The model.
 * @param s - The session.
 * @param frame - The frame of the fragment.
 * @returns The places, in the order drawn.
 */
export function placesOutside(m: ImportModel, s: ImportSession, frame: number): AddedPlace[] {
  const owner = `element:${frame}`;
  return s.added.filter((p) => p.owner === owner && placeSurface(m, s, p) !== owner);
}

/**
 * The role choice that gives a fragment this frame, or puts the found one back.
 *
 * @param base - The model of the first analysis: what the rules give.
 * @param m - The model.
 * @param frame - The frame of the fragment.
 * @param rect - The frame of the fragment; null — the found one.
 * @returns The choice, or null where the rules give the same: the frame is a fragment of that scene by the rules.
 */
export function fragmentChoice(base: ImportModel, m: ImportModel, frame: number, rect: Rect | null): RoleChoice | null {
  const r = fragmentRole(m, frame);
  if (!r) return null;
  const scene = sceneKeyOf(m, r);
  if (rect) return { kind: "fragment", scene, rect: { ...rect } };
  // Without a frame of its own the choice is needed only where the author also chose the role or the scene.
  const b = fragmentRole(base, frame);
  return b && JSON.stringify(sceneKeyOf(base, b)) === JSON.stringify(scene) ? null : { kind: "fragment", scene };
}

/**
 * The warning over the summary while a cut is cancelled (card 19.25): «Кадр 5: вырезка отменена — включите «Вырезка»
 * или смените роль строки»; several — the first and the number of the others.
 *
 * @param m - The model.
 * @param s - The session.
 * @returns The line, or null when every fragment is cut.
 */
export function uncutLine(m: ImportModel, s: ImportSession): string | null {
  const frames = [...s.uncut].filter((f) => fragmentRole(m, f) !== null).sort((a, b) => a - b);
  if (!frames.length) return null;
  const more = frames.length > 1 ? ` и ещё ${frames.length - 1}` : "";
  return `Кадр ${frames[0]}${more}: вырезка отменена — включите «Вырезка» или смените роль строки`;
}

/** The comparison of a fragment with its scene (card 19.28). */
export interface FragmentCompare {
  /** «Сравнение со сценой «Сцена 002» · рамка фрагмента — на обоих кадрах · вне рамки кадр совпадает со сценой». */
  note: string;
  /** The regions outside the frame where the frame differs from the scene, outlined on both. */
  outside: Rect[];
}

/**
 * Whether the frame differs from the scene outside the frame of the fragment.
 *
 * @param m - The model.
 * @param view - The fragment.
 * @returns The line over the pair and the regions; null — no comparison: the scene is of another size.
 */
export function fragmentCompare(m: ImportModel, view: FragmentView): FragmentCompare | null {
  const head = `Сравнение со сценой «${view.scene}» · рамка фрагмента — на обоих кадрах`;
  const own = m.analysis.prints.get(view.frame);
  let d: Difference | null = null;
  if (view.base?.kind === "frame") {
    const sp = m.analysis.prints.get(view.base.frame);
    d = sp && own ? difference(sp, own) : null;
  } else if (view.base?.kind === "existing") {
    const key = fragmentRole(m, view.frame)?.scene;
    const e = key?.kind === "existing" ? m.analysis.existing?.find((x) => x.key === key.key) : undefined;
    d = e && own ? difference(e.print, own) : null;
  }
  if (d && !d.sameSize) return null;
  if (!d) return { note: `${head} · кадры не сравнить: один из них не читается`, outside: [] };
  // Outside the dimmed window the frame is the scene, only darker: every cell differs by the dimming.
  if (view.found.source === "dim" && !view.fitted) {
    return { note: `${head} · вне рамки кадр — та же сцена, только темнее`, outside: [] };
  }
  const r = view.rect;
  const grown = { x: r.x - CELL, y: r.y - CELL, w: r.w + 2 * CELL, h: r.h + 2 * CELL };
  const within = (x: Rect) => x.x >= grown.x && x.y >= grown.y && x.x + x.w <= grown.x + grown.w
    && x.y + x.h <= grown.y + grown.h;
  const outside = d.many
    ? (d.bounds && !within(d.bounds) ? [d.bounds] : [])
    : d.regions.filter((x) => !within(x));
  if (!outside.length) return { note: `${head} · вне рамки кадр совпадает со сценой`, outside };
  const n = outside.length;
  const what = d.many ? "во многих местах" : `${n} ${plural(n, ["область", "области", "областей"])}`;
  return { note: `${head} · вне рамки кадр отличается от сцены: ${what}`, outside };
}
