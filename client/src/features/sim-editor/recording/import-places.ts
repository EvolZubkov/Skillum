/**
 * @module features/sim-editor/recording/import-places
 * @description What the frame of the import window carries, plan of the recording import, stage И2, task Р16 (cards
 * 19.9–19.11, 19.13–19.18, 19.32): the draft zones and the places of the draft fields of the scene or the fragment the
 * selected row stands for, the zones and places the author drew on it, the points of the clicks and of the wheel of
 * the selected visit; and what the properties say about the one selected on the frame. Pure: works on the model, the
 * session and the plan.
 *
 * A draft is fitted by its handles or by the numbers of its frame; fitted or confirmed («Границы верны», «Место
 * верно») it comes into the scenario without the mark of a draft, so the frame draws it solid. A place the author drew
 * lies on the row it was drawn on: a scene — then it is seen on every visit of the scene, a return included (card
 * 19.32) —, a fragment, or a visit made a scene.
 *
 * **On a fragment** (stage И3, task Р22, cards 19.27, 19.30): what lies inside the frame of the fragment stays inside
 * it — its handles stop at the edge — and its numbers count from the corner of the fragment; a place the frame left
 * outside goes onto the scene under the fragment and is seen there too.
 */
import { BUTTON, type Outcome } from "./actions";
import type { Rect } from "./compare";
import {
  fieldKey,
  zoneKey,
  type AddedPlace,
  type ImportModel,
  type ImportSession,
} from "./import-session";
import { fragmentRect, inside, placeSurface } from "./import-fragment";
import { elementOfKey, placeHow, sceneOfKey, splitKey } from "./import-rows";
import { clock, plural, type ImportPlan } from "./plan";
import type { SceneRef } from "./roles";
import type { Visit } from "./visits";

/** The least side of a drawn zone or place, px of the frame (card 19.13). */
export const MIN_SIDE = 8;

/** A zone or a place of a field on the frame. */
export interface Overlay {
  /** `zone@12`, `field@15`, `added:3`. */
  key: string;
  kind: "zone" | "field";
  rect: Rect;
  /** Still a guess of the import: drawn dashed. */
  draft: boolean;
  /** Drawn by the author. */
  added: boolean;
  /** The number of the first click of a zone, at its corner. */
  num: number | null;
  /** The tag of the selected one: «зона 4 · 98 × 22», «Поле 1 · 480 × 72». */
  tag: string;
  /** The tag of one the author drew, when not selected: «Зона · добавлена», «Поле 2 · добавлено». */
  addedTag: string | null;
  /** The tip. */
  title: string;
  /** Where it must stay: the frame of the fragment it lies on (task Р22); absent — the frame. */
  box?: Rect;
}

/** A point of the selected visit: a click, a turn of the wheel. */
export interface FramePoint {
  x: number;
  y: number;
  kind: "click" | "wheel";
  title: string;
}

/** The stable key of what a row lies on for drawing: a scene, a fragment, a visit made a scene; null — nothing. */
export function surfaceOf(m: ImportModel, key: string): string | null {
  const sc = sceneOfKey(m, key);
  if (sc) return `scene@${sc.first}`;
  // A candidate of an element lies on its element (card 19.60).
  const el = elementOfKey(m, key);
  if (el) return `element:${el.first}`;
  const [kind] = splitKey(key);
  return kind === "element" || kind === "visit" ? key : null;
}

/** Whether a draft belongs to the surface: its scene and its fragment. */
function onSurface(
  m: ImportModel,
  surface: string,
  owner: { scene: SceneRef; fragment: number | null },
  visit: number,
): boolean {
  const [kind, id] = splitKey(surface);
  if (kind === "element") return owner.fragment === Number(id);
  if (kind === "visit") return visit === Number(id) && owner.fragment === null;
  if (owner.fragment !== null || owner.scene.kind !== "new") return false;
  return m.analysis.roles.scenes[owner.scene.index]?.first === Number(id);
}

/** The numbers of the clicks of the recording, by event: every click counts, as the events of the visits name them. */
export function clickNumbers(m: ImportModel): Map<number, number> {
  const out = new Map<number, number>();
  m.analysis.rec.events.forEach((e, i) => { if (e.type === "click") out.set(i, out.size + 1); });
  return out;
}

/** The number of a draft zone in the plan, from 1. */
export const zoneNumber = (plan: ImportPlan, zone: number) => plan.zones.indexOf(zone) + 1;

/** The name of a place the author drew: «Поле N» after the fields of the plan. */
function addedFieldName(plan: ImportPlan, added: readonly AddedPlace[], id: number): string {
  const k = added.filter((p) => p.kind === "field").findIndex((p) => p.id === id);
  return `Поле ${plan.fieldBase + plan.fields.length + k + 1}`;
}

/**
 * The zones, places and points of the frame of a row.
 *
 * @param m - The model.
 * @param s - The session.
 * @param plan - The plan.
 * @param row - The stable key of the row.
 * @param visit - The selected visit, or null.
 * @returns The places, the points and the area of an autocompletion.
 */
export function overlaysOf(
  m: ImportModel,
  s: Pick<ImportSession, "rects" | "confirmed" | "added" | "choices">,
  plan: ImportPlan,
  row: string,
  visit: Visit | null,
): { places: Overlay[]; points: FramePoint[]; suggest: Rect | null } {
  const { actions, rec } = m.analysis;
  const surface = surfaceOf(m, row);
  const places: Overlay[] = [];
  // On a fragment what lies inside its frame stays there.
  const frag = surface?.startsWith("element:") ? fragmentRect(m, s, Number(surface.slice(8))) : null;
  const boxOf = (r: Rect) => (frag && inside(r, frag) ? { box: { ...frag } } : {});
  const clicks = clickNumbers(m);
  if (surface) {
    for (const z of plan.zones) {
      const zone = actions.zones[z];
      if (!zone.clicks.some((c) => onSurface(m, surface, zone.owner, c.visit))) continue;
      const key = zoneKey(m, z);
      const rect = s.rects.get(key) ?? zone.rect;
      const num = clicks.get(zone.clicks[0].event) ?? null;
      places.push({ key, kind: "zone", rect, draft: !s.rects.has(key) && !s.confirmed.has(key), added: false, num,
        ...boxOf(rect),
        tag: `зона ${zoneNumber(plan, z)} · ${rect.w} × ${rect.h}`, addedTag: null,
        title: `Заготовка зоны ${zoneNumber(plan, z)}: ${zone.found === "image" ? "рамка по изображению"
          : `кнопку не нашли — рамка ${BUTTON.w} × ${BUTTON.h}`}` });
    }
    for (const f of plan.fields) {
      const field = actions.fields[f.index];
      if (!onSurface(m, surface, field.owner, field.visit)) continue;
      const key = fieldKey(m, f.index);
      const rect = s.rects.get(key) ?? field.rect;
      places.push({ key, kind: "field", rect, draft: !s.rects.has(key) && !s.confirmed.has(key), added: false,
        ...boxOf(rect), num: null, tag: `${f.name} · ${rect.w} × ${rect.h}`, addedTag: null,
        title: `Место поля «${f.name}» ${placeHow(m, f.index)}` });
    }
    // A place drawn on a fragment is seen on it wherever it is; one its frame left outside, on the scene too.
    for (const p of s.added.filter((x) => x.owner === surface || placeSurface(m, s, x) === surface)) {
      const name = p.kind === "zone" ? "зона" : addedFieldName(plan, s.added, p.id);
      places.push({ key: `added:${p.id}`, kind: p.kind, rect: p.rect, draft: false, added: true, num: null,
        ...boxOf(p.rect),
        tag: `${name} · ${p.rect.w} × ${p.rect.h}`,
        addedTag: p.kind === "zone" ? "Зона · добавлена" : `${name} · добавлено`,
        title: p.kind === "zone" ? "Зона, добавленная автором: без реакции, реакция — после импорта"
          : "Место поля, добавленное автором: вид «Текст», значение — после импорта" });
    }
  }
  const points: FramePoint[] = [];
  for (const i of visit?.events ?? []) {
    const e = rec.events[i];
    if (e.type === "click" && e.inside) points.push({ x: e.x, y: e.y, kind: "click", title: `Клик ${clicks.get(i)}` });
    if (e.type === "wheel" && e.inside) points.push({ x: e.x, y: e.y, kind: "wheel", title: "Колесо" });
  }
  const suggest = visit && actions.absorbed.get(visit.frame) === "suggest"
    ? actions.fields.find((f) => f.suggest)?.suggest ?? null : null;
  return { places, points, suggest };
}

/** «4 и 6», «1, 2 и 3». */
export function andList(items: readonly (string | number)[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} и ${items[items.length - 1]}`;
}

/** The properties of what is selected on the frame. */
export type ObjectView = (
  | {
    kind: "zone";
    key: string;
    path: string;
    title: string;
    line: string;
    rect: Rect;
    /** Where the frame came from, under its numbers. */
    found: string;
    /** The author fitted it: the way back to the found frame. */
    fitted: boolean;
    confirmed: boolean;
    clicks: { label: string; value: string }[];
    clicksDesc: string;
    reaction: string;
  }
  | {
    kind: "field";
    key: string;
    path: string;
    title: string;
    line: string;
    rect: Rect;
    found: string;
    fitted: boolean;
    confirmed: boolean;
    /** The click before the series that missed the place and stays a zone (card 19.18), or null. */
    missed: { text: string; desc: string } | null;
    value: string;
  }
  | {
    kind: "addedZone" | "addedField";
    key: string;
    id: number;
    path: string;
    title: string;
    line: string;
    rect: Rect;
    /** Under the frame of a place drawn on a return: where it lies. */
    desc: string | null;
  }) & {
  /** The corner of the fragment it lies on (task Р22): its numbers are shown from there. */
  origin?: { x: number; y: number };
  /** «От угла фрагмента «Элемент 002»: на кадре — 27, 268». */
  corner?: string;
};

/**
 * The properties of the zone or the place selected on the frame (cards 19.13, 19.15–19.18, 19.32), or null.
 *
 * @param m - The model.
 * @param s - The session.
 * @param plan - The plan.
 * @param key - What is selected: `zone@12`, `field@15`, `added:3`.
 * @param visit - The visit shown.
 * @returns The properties.
 */
export function objectView(
  m: ImportModel,
  s: Pick<ImportSession, "rects" | "confirmed" | "removed" | "added" | "choices">,
  plan: ImportPlan,
  key: string,
  visit: Visit | null,
): ObjectView | null {
  const v = objectBase(m, s, plan, key, visit);
  if (!v) return null;
  // The fragment it lies on, and whether its frame holds it (task Р22, cards 19.27, 19.30).
  const { actions } = m.analysis;
  let frame: number | null = null;
  let outside = false;
  if (key.startsWith("added:")) {
    const p = s.added.find((x) => x.id === Number(key.slice(6)));
    if (p?.owner.startsWith("element:")) {
      frame = Number(p.owner.slice(8));
      outside = placeSurface(m, s, p) !== p.owner;
    }
  } else if (key.startsWith("zone@")) {
    frame = actions.zones.find((z) => zoneKey(m, z.index) === key)?.owner.fragment ?? null;
  } else if (key.startsWith("field@")) {
    frame = actions.fields.find((x) => fieldKey(m, x.index) === key)?.owner.fragment ?? null;
  }
  const rect = frame !== null ? fragmentRect(m, s, frame) : null;
  if (frame === null || !rect) return v;
  const name = plan.elements.find((e) => e.kind === "layer" && e.source === frame)?.name ?? `слой кадра ${frame}`;
  const at = v.path.lastIndexOf(" › ");
  const path = `${v.path.slice(0, at)} › «${name}»${v.path.slice(at)}`;
  if (outside || !inside(v.rect, rect)) {
    const zone = v.kind === "zone" || v.kind === "addedZone";
    const line = v.kind === "addedZone" || v.kind === "addedField"
      ? `Добавлен${zone ? "а" : "о"} автором · ${zone ? "вышла" : "вышло"} из фрагмента — будет на сцене`
      : v.line;
    // It lies on the scene: the path does not pass through the layer.
    return { ...v, line };
  }
  return {
    ...v, path, origin: { x: rect.x, y: rect.y },
    corner: `От угла фрагмента «${name}»: на кадре — ${v.rect.x}, ${v.rect.y}`,
  };
}

/** The properties of the zone or the place selected on the frame, before the fragment it may lie on. */
function objectBase(
  m: ImportModel,
  s: Pick<ImportSession, "rects" | "confirmed" | "removed" | "added">,
  plan: ImportPlan,
  key: string,
  visit: Visit | null,
): ObjectView | null {
  const { rec, actions, passage } = m.analysis;
  const clicks = clickNumbers(m);
  const at = visit ? `Запись › Кадр ${visit.frame}${visit.first ? "" : " · возврат"}` : "Запись";
  const elName = (frame: number) =>
    plan.elements.find((e) => e.kind === "layer" && e.source === frame)?.name ?? `слой кадра ${frame}`;
  const reactionOf = (o: Outcome) => (o.kind === "goto" ? `Переход на сцену «${plan.sceneName(o.scene)}»`
    : o.kind === "show" ? `Показать «${elName(o.fragment)}»` : o.kind === "hide" ? `Скрыть «${elName(o.fragment)}»`
      : "Нет");
  if (key.startsWith("added:")) {
    const p = s.added.find((x) => x.id === Number(key.slice(6)));
    if (!p) return null;
    const v = passage.visits[p.visit];
    const onFragment = p.owner.startsWith("element:");
    const ret = v && !v.first;
    const sc = sceneOfKey(m, p.owner);
    const first = sc ? passage.visits.find((x) => x.frame === sc.first && x.first) : undefined;
    const desc = ret && sc && first
      ? `Ляжет на сцену «${plan.sceneName({ kind: "new", index: sc.index })}»: видно и на первом посещении, `
        + `кадр ${first.frame} в ${clock(first.t)}`
      : null;
    if (p.kind === "zone") {
      return { kind: "addedZone", key, id: p.id, path: `${at} › Зона`, title: "Зона · добавлена", rect: p.rect, desc,
        line: onFragment ? "Добавлена автором · на фрагменте, в записи клика здесь нет"
          : ret ? "Добавлена автором на возврате · в записи клика здесь нет"
            : "Добавлена автором · в записи клика здесь нет" };
    }
    return { kind: "addedField", key, id: p.id, path: `${at} › Поле`, title: addedFieldName(plan, s.added, p.id),
      rect: p.rect, desc,
      line: ret ? "Добавлено автором на возврате · в записи ввода здесь нет"
        : "Добавлено автором · в записи ввода здесь нет" };
  }
  if (key.startsWith("zone@")) {
    const zone = actions.zones.find((z) => zoneKey(m, z.index) === key);
    if (!zone) return null;
    const rect = s.rects.get(key) ?? zone.rect;
    const nums = zone.clicks.map((c) => clicks.get(c.event) ?? 0);
    const times = zone.clicks.map((c) => clock(rec.events[c.event].t));
    const line = zone.clicks.length > 1
      ? `Клики ${andList(nums)} · ${andList(times)}`
      : `Клик ${nums[0]} · ${times[0]}`;
    const inside = (x: number, y: number) => x >= rect.x && y >= rect.y && x <= rect.x + rect.w && y <= rect.y + rect.h;
    const rows = zone.clicks.map((c, k) => {
      const e = rec.events[c.event];
      const xy = e.type === "click" ? `${e.x}, ${e.y}` : "";
      const back = passage.visits[c.visit] && !passage.visits[c.visit].first ? ", после возврата" : "";
      const out = e.type === "click" && !inside(e.x, e.y) ? " · вне рамки: своя зона" : "";
      return { label: `Клик ${nums[k]}`, value: `${xy} · ${times[k]}${back}${out}` };
    });
    const n = zone.clicks.length;
    const clicksDesc = n > 1
      ? `${n === 2 ? "Обе точки" : "Все точки"} внутри рамки — одна зона и `
        + `${n === 2 ? "две вехи" : `${n} ${plural(n, ["веха", "вехи", "вех"])}`}. `
        + "Точка, оставшаяся вне рамки, получит свою зону"
      : "Точка, оставшаяся вне рамки, получит свою зону";
    return {
      kind: "zone", key, path: `${at} › Зона`, title: `Зона ${zoneNumber(plan, zone.index)}`, line, rect,
      found: zone.found === "image" ? "Найдена по изображению вокруг точки клика"
        : `Кнопку не нашли: рамка ${BUTTON.w} × ${BUTTON.h} вокруг точки клика`,
      fitted: s.rects.has(key), confirmed: s.confirmed.has(key), clicks: rows, clicksDesc,
      reaction: reactionOf(zone.clicks[0].outcome),
    };
  }
  if (key.startsWith("field@")) {
    const f = actions.fields.find((x) => fieldKey(m, x.index) === key);
    if (!f) return null;
    const name = plan.fields.find((x) => x.index === f.index)?.name ?? f.scenario?.name ?? `Поле ${f.index + 1}`;
    const e = rec.events[f.event];
    const len = e.type === "text" ? e.length : 0;
    const typed = `ввод ${len} ${plural(len, ["символ", "символа", "символов"])} · ${clock(e.t)}`;
    const focus = f.focus !== null ? `Клик в поле · ${clock(rec.events[f.focus].t)} · ` : f.missed !== null
      ? `Клик перед вводом · ${clock(rec.events[f.missed].t)} · ` : "";
    const how = placeHow(m, f.index);
    const found = f.source === "click" && f.focus !== null
      ? `По разнице кадров вокруг клика в поле, ${clock(rec.events[f.focus].t)}: изменилось при вводе`
      : how[0].toUpperCase() + how.slice(1);
    const missedEvent = f.missed !== null ? rec.events[f.missed] : null;
    const missedKey = f.missed !== null
      ? actions.zones.find((z) => z.clicks.some((c) => c.event === f.missed)) : undefined;
    const missed = missedEvent && missedEvent.type === "click"
      ? missedKey && s.removed.has(zoneKey(m, missedKey.index))
        ? { text: `${missedEvent.x}, ${missedEvent.y} — заготовка зоны удалена`, desc: "Клик в сценарий не идёт" }
        : { text: `${missedEvent.x}, ${missedEvent.y} — заготовка зоны: экран после клика не сменился, реакции нет`,
          desc: "Не нужна — выделите её на кадре и удалите" }
      : null;
    return {
      kind: "field", key, path: `${at} › Поле`, title: name,
      line: `${focus}${focus ? typed : typed[0].toUpperCase() + typed.slice(1)}`,
      rect: s.rects.get(key) ?? f.rect, found, fitted: s.rects.has(key), confirmed: s.confirmed.has(key), missed,
      value: f.value !== null ? `«${f.value}» · веха «Значение»`
        : "Не записано: запись без --text · веха «Любое значение»",
    };
  }
  return null;
}

/**
 * Clamp a rectangle into the frame, its sides at least {@link MIN_SIDE}.
 *
 * @param r - The rectangle.
 * @param size - The size of the frame.
 * @returns The rectangle, whole pixels.
 */
export function clampRect(r: Rect, size: { w: number; h: number }): Rect {
  const w = Math.max(MIN_SIDE, Math.min(Math.round(r.w), size.w));
  const h = Math.max(MIN_SIDE, Math.min(Math.round(r.h), size.h));
  const x = Math.max(0, Math.min(Math.round(r.x), size.w - w));
  const y = Math.max(0, Math.min(Math.round(r.y), size.h - h));
  return { x, y, w, h };
}
