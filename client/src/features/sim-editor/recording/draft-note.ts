/**
 * @module features/sim-editor/recording/draft-note
 * @description What the properties of a selected object say of an import, plan of the recording import, stage И2,
 * task Р19 (cards 19.49, 19.52, 19.53, 19.54, 19.55): the line of a draft over the fields — «Заготовка из записи: …» —
 * with the button that confirms it («Границы верны» of a zone, «Место верно» of a field place, «Переход верен» of a
 * transition), and «Из записи» of a route or a device the import made. Pure: the window passes the result to the
 * inspector.
 */
import type { Scenario } from "@shared/sim/contract";
import type { Selection } from "../document/selection";
import { selectionKey } from "../document/selection";
import { draftKeys, markState, placePin, type ImportMark } from "./marks";

/** What the properties show of an import. */
export interface DraftNote {
  /** The line of the banner; null — no banner, only the facts. */
  text: string | null;
  /** The button that confirms the draft, and the mark it removes. */
  confirm: { label: string; mark: ImportMark } | null;
  /** «Из записи»: pairs of a name and a value; empty — none. */
  facts: [string, string][];
}

/** The line of a route made by the import (card 19.52). */
export const ROUTE_DRAFT_TEXT =
  "Маршрут из записи: каждое действие прохода — веха, порядок — стрелками. Лишнее снимите на карте";

/**
 * What the properties of the selection say of an import.
 *
 * @param s - The document.
 * @param marks - Every mark of the window.
 * @param sel - The selection.
 * @returns The note, or null when the import has nothing to say of it.
 */
export function draftNote(s: Scenario, marks: readonly ImportMark[], sel: Selection | null): DraftNote | null {
  if (!sel || !marks.length) return null;
  const live = marks.filter((m) => markState(s, m) === "active");
  const note = (text: string | null, confirm: DraftNote["confirm"] = null, facts: [string, string][] = []) =>
    ({ text, confirm, facts });
  switch (sel.kind) {
    case "zone": {
      const own = (m: ImportMark) => m.device === sel.device && "zone" in m && m.zone === sel.zone
        && m.scene === sel.scene;
      const z = live.find((m) => m.kind === "zone" && own(m));
      if (z?.kind === "zone") {
        const what = z.note ? `${z.note} — проверьте её` : "рамка найдена по записи — проверьте её";
        return note(`Заготовка из записи: ${what}`, { label: "Границы верны", mark: z });
      }
      const l = live.find((m) => m.kind === "leads" && own(m));
      if (l?.kind === "leads") return note(`${l.text}. Реакция зоны не изменена`, { label: "Переход верен", mark: l });
      return null;
    }
    case "fieldPlace": {
      const f = live.find((m) => m.kind === "field" && m.device === sel.device && m.scene === sel.scene
        && m.field === sel.field);
      if (f?.kind !== "field") return null;
      if (f.pin === null) return note("Заготовка из записи: задайте верное значение поля");
      const what = f.note ? `${f.note} — проверьте его` : "проверьте место";
      return note(`Заготовка из записи: ${what}`, { label: "Место верно", mark: f });
    }
    case "event": {
      if (sel.event !== "enter") return null;
      const p = live.find((m) => m.kind === "pause" && m.device === sel.device && m.scene === sel.scene);
      if (p?.kind !== "pause") return null;
      const what = p.note ?? "переход через паузу записи";
      return note(`Заготовка из записи: ${what}. Что делал участник, неизвестно — замените переход зоной или `
        + "сочетанием", { label: "Переход верен", mark: p });
    }
    case "route": {
      const o = live.find((m) => m.kind === "origin" && m.device === sel.device && m.route === sel.route);
      const facts = o?.kind === "origin" ? o.routeFacts : [];
      const draft = draftKeys(s, marks).has(selectionKey(sel));
      return draft || facts.length ? note(draft ? ROUTE_DRAFT_TEXT : null, null, facts) : null;
    }
    case "device": {
      const o = live.find((m) => m.kind === "origin" && m.device === sel.device && m.deviceFacts !== null);
      return o?.kind === "origin" && o.deviceFacts ? note(null, null, o.deviceFacts) : null;
    }
    default:
      return null;
  }
}

/**
 * The number of the active drafts on each scene of a device, for the cards of the map (card 19.52): zones, field
 * places and transitions; the facts of an origin and the lines of a zone of the scenario are no drafts.
 *
 * @param s - The document.
 * @param marks - Every mark of the window.
 * @param device - The device.
 * @returns The count by scene; scenes without a draft are not in it.
 */
export function draftsByScene(s: Scenario, marks: readonly ImportMark[], device: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of marks) {
    if (m.kind === "origin" || m.kind === "leads" || m.device !== device) continue;
    if (markState(s, m) !== "active") continue;
    out.set(m.scene, (out.get(m.scene) ?? 0) + 1);
  }
  return out;
}

/**
 * The drafts of an import the canvas of a scene marks (card 19.49): the zones of the active marks and the field places
 * still as the import put them.
 *
 * @param s - The document.
 * @param marks - Every mark of the window.
 * @param device - The device shown.
 * @param scene - The scene shown.
 * @returns `zone:<id>` and `field:<id>`.
 */
export function canvasDrafts(s: Scenario, marks: readonly ImportMark[], device: string, scene: string): Set<string> {
  const out = new Set<string>();
  for (const m of marks) {
    if (m.device !== device || (m.kind !== "zone" && m.kind !== "field") || m.scene !== scene) continue;
    if (markState(s, m) !== "active") continue;
    if (m.kind === "zone") {
      out.add(`zone:${m.zone}`);
      continue;
    }
    // A place confirmed or moved is no draft on the canvas, whatever the right value.
    const place = s.variants.find((v) => v.id === device)?.scenes.find((x) => x.id === scene)?.fields
      ?.find((x) => x.field === m.field);
    if (m.pin !== null && place && placePin(place) === m.pin) out.add(`field:${m.field}`);
  }
  return out;
}

/**
 * The number of the active drafts of the document, for the result of a test run (card 19.50).
 *
 * @param s - The document.
 * @param marks - Every mark of the window.
 * @returns The count.
 */
export function draftCount(s: Scenario, marks: readonly ImportMark[]): number {
  return marks.filter((m) => m.kind !== "origin" && m.kind !== "leads" && markState(s, m) === "active").length;
}
