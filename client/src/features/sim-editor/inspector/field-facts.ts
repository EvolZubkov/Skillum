/**
 * @module features/sim-editor/inspector/field-facts
 * @description What the description of a field says in words (plan Э4, task 2; cards 5.1–5.3, 5.9; decisions 95, 96,
 * 99): who reads its correct value, the texts of the deletion dialog of an option, the hints of the panel. Pure, so the
 * texts are tested without rendering.
 */
import type { Effect, FieldDef, Scenario } from "@shared/sim/contract";
import { commandAt, consoleOf } from "../document/consoles";
import { goalCheckName } from "../document/goal";
import { referencesTo, type Reference } from "../document/references";
import { conditionText, describeEffect, eventTitle, nested } from "./reaction-text";

/** Under «Вид поля» (decision 95). */
export const KIND_NOTE = "Правила и места прежнего вида сохраняются до конца сеанса: вернёте прежний вид — вернутся и они";

/** The hint of «Неверный ввод — сбой» with a correct value (decision 99). */
export const FAULT_DESC = "Неверное значение при фиксации — сбой: штраф точности, шаг без продвижения. Выключен — значение судят только проверка цели, вехи и ветки";

/** The hint of «Неверный ввод — сбой» without a correct value. */
export const FAULT_NEEDS = "Нужно верное значение";

/** The titles of the kinds in «Вид поля». */
export const KIND_TITLE: Record<FieldDef["kind"], string> = { text: "Текст", check: "Флажок", choice: "Выбор" };

const quoted = (xs: readonly string[]) => [...new Set(xs)].map((x) => `«${x}»`).join(", ");

/**
 * Who reads the correct value of a field, in words (decision 99, cards 5.1–5.3).
 *
 * @param s - The scenario.
 * @param f - The field.
 * @returns The line under «Верное значение».
 */
export function readersText(s: Scenario, f: FieldDef): string {
  const refs = referencesTo(s, { kind: "correct", field: f.id });
  const checks: string[] = [];
  const routes: string[] = [];
  const scenes: string[] = [];
  for (const r of refs) {
    const w = r.where;
    if (w.kind === "goalCheck") checks.push(goalCheckName(s, s.goal!.checks[w.index], w.index));
    if (w.kind === "milestone") {
      const v = s.variants.find((x) => x.id === w.device);
      routes.push(v?.routes?.find((x) => x.id === w.route)?.title ?? w.route);
    }
    if (w.kind === "event") {
      const v = s.variants.find((x) => x.id === w.device);
      scenes.push(v?.scenes.find((x) => x.id === w.scene)?.title ?? w.scene);
    }
  }
  const parts: string[] = [];
  if (checks.length) parts.push(`${checks.length > 1 ? "проверки цели" : "проверка цели"} ${quoted(checks)}`);
  const nRoutes = new Set(routes).size;
  if (nRoutes) parts.push(`${nRoutes > 1 ? "вехи маршрутов" : "вехи маршрута"} ${quoted(routes)}`);
  const nScenes = new Set(scenes).size;
  if (nScenes) parts.push(`ветки «Значение верное / неверное» ${nScenes > 1 ? "на сценах" : "на сцене"} ${quoted(scenes)}`);
  const unset = f.correct === undefined || (typeof f.correct === "object" && f.correct.rules.length === 0);
  if (!parts.length) {
    return unset
      ? "Не задано — поле никогда не бывает неверным. Никто не читает: поля нет в цели, вех и веток на нём нет"
      : "Никто не читает: поля нет в цели, вех и веток «Значение верное / неверное» на нём нет. Значение можно не задавать";
  }
  const readers = `Читают: ${parts.join("; ")}`;
  return unset ? `Не задано — поле никогда не бывает неверным. ${readers} — пока значение не задано, это ошибки проверок` : readers;
}

/** What a deletion dialog deletes: the texts of an option, an operation and a field differ (cards 5.9, 8.16, 5.12). */
export type RefWhat = "option" | "operation" | "field";

/** One line of the deletion dialog: where the reference is and what becomes of it. */
export interface RefLine {
  title: string;
  desc: string;
}

/**
 * Where a reference is, in words.
 *
 * @param s - The scenario.
 * @param r - The reference.
 * @returns The title of the line.
 */
export function referencePlace(s: Scenario, r: Reference): string {
  const w = r.where;
  const sceneTitle = (device: string, scene: string) =>
    s.variants.find((v) => v.id === device)?.scenes.find((x) => x.id === scene)?.title ?? scene;
  switch (w.kind) {
    case "field": {
      const f = s.fields?.find((x) => x.id === w.field);
      return `Поле «${f?.title ?? w.field}»`;
    }
    case "place": return `Место поля на сцене «${sceneTitle(w.device, w.scene)}»`;
    case "event": {
      const ev = eventTitle(s, w.device, w.scene, w.event);
      const where = `${ev} на сцене «${sceneTitle(w.device, w.scene)}»`;
      if (w.branch === "otherwise") return `«Иначе» события «${nested(where)}»`;
      const sc = s.variants.find((v) => v.id === w.device)?.scenes.find((x) => x.id === w.scene);
      const holder = w.event === "enter" ? sc?.onEnter
        : "zone" in w.event ? sc?.zones?.find((z) => z.id === (w.event as { zone: string }).zone)
          : "key" in w.event ? sc?.keys?.find((k) => k.id === (w.event as { key: string }).key)
            : sc?.fields?.find((p) => p.field === (w.event as { field: string }).field)?.onCommit;
      const when = holder?.branches?.[w.branch]?.when;
      const own = typeof w.event === "object" && "field" in w.event ? w.event.field : undefined;
      const cond = conditionText(s, when, own);
      return cond ? `Ветка «${nested(cond)}» события «${nested(ev)}»` : where;
    }
    case "menu": return `Меню «${w.menu}»${w.item ? `, пункт «${w.item}»` : ""}`;
    case "goalCheck": return `Проверка цели «${goalCheckName(s, s.goal!.checks[w.index], w.index)}»`;
    case "milestone": {
      const v = s.variants.find((x) => x.id === w.device);
      return `Веха маршрута «${v?.routes?.find((x) => x.id === w.route)?.title ?? w.route}»`;
    }
    case "trap": {
      const v = s.variants.find((x) => x.id === w.device);
      return `Ловушка маршрута «${v?.routes?.find((x) => x.id === w.route)?.title ?? w.route}»`;
    }
    case "consoleCommand": {
      const c = consoleOf(s, w.console);
      const where = w.mode === undefined ? "во всех режимах" : `в режиме «${c?.modes.find((m) => m.id === w.mode)?.title ?? w.mode}»`;
      const head = `Команда «${commandWords(s, w.console, w.command)}» ${where} консоли «${c?.title ?? w.console}»`;
      return w.branch === "otherwise" ? `«Иначе»: ${head}` : head;
    }
    case "consoleTrap": {
      const c = consoleOf(s, w.console);
      return `Недоступная команда в режиме «${c?.modes.find((m) => m.id === w.mode)?.title ?? w.mode}» консоли «${c?.title ?? w.console}»`;
    }
    case "consoleDict":
      return `Команда «${commandWords(s, w.console, w.command)}» в словаре консоли «${consoleOf(s, w.console)?.title ?? w.console}»`;
  }
}

/** A dictionary command as it is typed: the name, and for a subcommand the name of its command first. */
function commandWords(s: Scenario, console: string, path: string): string {
  const c = consoleOf(s, console);
  if (!c) return path;
  const [top, sub] = path.split("/");
  const head = commandAt(c, top)?.name ?? top;
  return sub === undefined ? head : `${head} ${commandAt(c, path)?.name ?? sub}`;
}

/**
 * What the deletion does to a reference, in words (cards 5.9, 8.16).
 *
 * @param s - The scenario.
 * @param r - The reference.
 * @param what - What is deleted.
 * @returns The description of the line.
 */
export function referenceChange(s: Scenario, r: Reference, what: RefWhat = "option"): string {
  const out: string[] = [];
  if (r.gone) return "Место уберётся со сцены";
  if (r.captures) return r.captures === 1 ? "Значение команды больше не запишется в поле" : "Значения команды больше не запишутся в поле";
  if (r.askField) out.push("Ответ на вопрос в консоли больше не запишется в поле");
  if (r.askCondition) out.push("Условие с полем уберётся из ветки ответа на вопрос в консоли");
  if (r.frames) out.push(r.frames === 1 ? "Рамки отметки и зоны нажатия варианта удалятся" : "Рамки и строки списка варианта удалятся");
  if (r.values?.includes("initial")) out.push("Начальное значение станет «не выбрано»");
  if (r.values?.includes("correct")) out.push("Верное значение станет «не задано», «Неверный ввод — сбой» выключится");
  const owner = r.where.kind === "goalCheck" ? "проверка" : r.where.kind === "milestone" ? "веха" : r.where.kind === "trap" ? "ловушка" : "ветка";
  const subject = what === "operation" ? "Условие с операцией уберётся" : what === "field" ? "Условие с полем уберётся" : "Условие очистится";
  if (r.condition === "cleared") out.push(`${subject} — ${owner} без ${what === "option" ? "условия" : "условий"} станет ошибкой проверок`);
  // A branch that only loses a row of its condition stays with its reactions (card 5.12).
  const rowOnly = what === "field" && r.condition === "trimmed" && owner === "ветка" && !r.removed?.length;
  if (rowOnly) return "Строка условия с полем уберётся; ветка и её реакции останутся";
  if (r.condition === "trimmed") out.push(`${subject === "Условие очистится" ? "Условие с вариантом уберётся" : subject}, остальные условия останутся`);
  // An operation needs no name inside its own dialog: «Отметить операцию».
  const fx = (e: Effect) => `«${"operation" in e ? "Отметить операцию" : describeEffect(s, e)}»`;
  const kept = r.kept ?? [];
  const keptText = kept.length ? `${kept.length > 1 ? "реакции" : "реакция"} ${kept.map(fx).join(", ")} ${kept.length > 1 ? "останутся" : "останется"}` : "";
  if (r.removed?.length) {
    out.push(`${r.removed.length > 1 ? "Реакции" : "Реакция"} ${r.removed.map(fx).join(", ")} ${r.removed.length > 1 ? "уберутся" : "уберётся"}${keptText ? `; ${keptText}` : ""}`);
  } else if (r.condition && keptText) out.push(keptText);
  return out.join("; ");
}

/**
 * The lines of a deletion dialog.
 *
 * @param s - The scenario.
 * @param refs - The references.
 * @param what - What is deleted: the texts of an option, an operation and a field differ (cards 5.9, 8.16, 5.12).
 * @returns The lines, in document order.
 */
export function referenceLines(s: Scenario, refs: readonly Reference[], what: RefWhat = "option"): RefLine[] {
  return refs.map((r) => ({ title: referencePlace(s, r), desc: referenceChange(s, r, what) }));
}

/**
 * «На вариант ссылаются N объектов сценария» with the number agreeing.
 *
 * @param what - «вариант», «операцию» or «поле»: the references of an option are cleared, the others removed.
 * @param n - The number of references.
 * @returns The sentence.
 */
export function referencesLead(what: string, n: number): string {
  const tens = n % 100;
  const ones = n % 10;
  const verb = ones === 1 && tens !== 11 ? "ссылается" : "ссылаются";
  const noun = ones === 1 && tens !== 11 ? "объект" : ones >= 2 && ones <= 4 && (tens < 12 || tens > 14) ? "объекта" : "объектов";
  return `На ${what} ${verb} ${n} ${noun} сценария. После удаления ссылки ${what === "вариант" ? "очистятся" : "уберутся"}. Действие отменяется Ctrl+Z.`;
}
