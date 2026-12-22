/**
 * @module features/sim-editor/inspector/transition-panels
 * @description The transitions in the properties (decision 126, addendum 2026-12-14): the sections «Входы на сцену» and
 * «Выходы со сцены» of a scene — always, not only while the layer of the canvas is on (owner, 2026-12-22; cards 6.16,
 * 10.32) — and the panel of a pair of scenes selected on the map in the «Переходы» view (card 10.33). They only read
 * the reactions: a transition is changed on the scene, in its reaction.
 *
 * The texts are shared with the layer of the canvas: an event «Клик «Сохранить»», its condition «если …», «иначе»,
 * «через 0,8 с», the target «Карточка документа», «Завершить прогон», «Провал: …».
 *
 * Step 2 of PLAN_sim_transitions.md: a row of «Выходы со сцены» selects its link, and the selected link has its own
 * panel (card 6.17) — the event, the branch, the condition, the delay, where it leads, «Открыть реакцию» and
 * «Открыть сцену …».
 */
import { FormField, Text, Button } from "@skillum/ui-kit";
import type { Scenario, Variant } from "@shared/sim/contract";
import {
  deviceTransitions, sceneEntries, sceneExits, sourceKey, type Transition, type TransitionTarget,
} from "@shared/sim/transitions";
import type { Selection } from "../document/selection";
import { eventOfTransition } from "../document/exit-edit";
import { Icon } from "../window/icons";
import { eventKey, eventTitle } from "../reactions/reactions-model";
import { conditionText } from "./reaction-text";
import { delayText } from "./facts";

/**
 * The event a transition hangs on, as the properties name it.
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param t - The transition.
 * @returns «Вход на сцену», «Клик «Сохранить»», «Ctrl+S», «Пункт «Файл › Создать входящий»».
 */
export function transitionEvent(s: Scenario, v: Variant, t: Transition): string {
  const scene = v.scenes.find((x) => x.id === t.from);
  const src = t.source;
  switch (src.kind) {
    case "enter": return "Вход на сцену";
    case "zone": return scene ? eventTitle(s, scene, { zone: src.zone }) : src.title;
    case "field": return scene ? eventTitle(s, scene, { field: src.field }) : src.title;
    case "menu": return `Пункт «${src.title}»`;
    default: return src.title;
  }
}

/**
 * The condition of a transition in a few words: «если …», «иначе», and the delay «через 0,8 с».
 *
 * @param s - The scenario.
 * @param t - The transition.
 * @returns The text; empty — no condition and no delay.
 */
export function transitionCondition(s: Scenario, t: Transition): string {
  const parts: string[] = [];
  if (t.branch === "otherwise") parts.push("иначе");
  else if (t.when !== undefined) parts.push(`если ${conditionText(s, t.when, t.source.kind === "field" ? t.source.field : undefined)}`);
  if (t.delayMs) parts.push(`через ${delayText(t.delayMs)}`);
  return parts.join(", ");
}

/**
 * The short mark of a link on the canvas: links of neighbouring zones run close, so only the kind of the condition and
 * the delay — «если», «иначе», «если · 0,3 с» (card 6.16).
 *
 * @param t - The transition.
 * @returns The mark; empty — none.
 */
export function transitionMark(t: Transition): string {
  return [t.branch === "otherwise" ? "иначе" : t.when !== undefined ? "если" : "", t.delayMs ? delayText(t.delayMs) : ""].filter(Boolean).join(" · ");
}

/**
 * The title of a target: the scene, «Завершить прогон», «Провал: …».
 *
 * @param v - The device.
 * @param to - The target.
 * @returns The title.
 */
export function targetTitle(v: Variant, to: TransitionTarget): string {
  if ("scene" in to) return v.scenes.find((x) => x.id === to.scene)?.title ?? to.scene;
  if ("finish" in to) return "Завершить прогон";
  return to.fail ? `Провал: ${to.fail}` : "Провал";
}

/** The icon of a target. */
export const targetIcon = (to: TransitionTarget): string => ("scene" in to ? "arrow-right" : "finish" in to ? "circle-stop" : "circle-x");

/** The colour of a link and its icon: neutral transitions and finale, a red fail (decision 87). */
export const targetColor = (to: TransitionTarget): string => ("scene" in to ? "var(--ou-neutral-900)" : "finish" in to ? "var(--ou-neutral-500)" : "var(--ou-error-default)");

/**
 * The events of several transitions in one line: «Клик «ОК» — если …; Escape».
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param via - The transitions.
 * @returns The line.
 */
export function eventsText(s: Scenario, v: Variant, via: Transition[]): string {
  return via.map((t) => {
    const c = transitionCondition(s, t);
    return `${transitionEvent(s, v, t)}${c ? ` — ${c}` : ""}`;
  }).join("; ");
}

/**
 * A row of a section: an icon, the title and the events under it.
 *
 * @param p - The icon, its colour, the title and the caption.
 * @returns The row.
 */
function Row(p: { icon: string; color?: string; title: string; caption: React.ReactNode; onClick?: () => void; selected?: boolean }) {
  const go = p.onClick;
  return (
    <div
      className={`tb-simed-routescene tb-simed-exitrow${p.selected ? " is-selected" : ""}`}
      {...(go ? { role: "button", tabIndex: 0, onClick: go, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } } } : {})}
    >
      <span className="tb-simed-routescene__ico" style={p.color ? { color: p.color } : undefined}><Icon name={p.icon} size={16} /></span>
      <span className="ou-stack ou-stack--gap-0">
        <Text variant="body-s">{p.title}</Text>
        <Text variant="caption" tone="muted">{p.caption}</Text>
      </span>
    </div>
  );
}

/**
 * The selection of a link.
 *
 * @param device - The device.
 * @param t - The transition.
 * @returns The selection.
 */
export function exitSelection(device: string, t: Transition): Extract<Selection, { kind: "exit" }> {
  return { kind: "exit", device, scene: t.from, source: sourceKey(t.source), branch: t.branch, effect: t.effect };
}

/**
 * Does a selection name this transition?
 *
 * @param sel - The selection.
 * @param t - The transition.
 * @returns `true` when it does.
 */
export function isExitSelected(sel: Selection | null | undefined, t: Transition): boolean {
  return sel?.kind === "exit" && sel.scene === t.from && sel.source === sourceKey(t.source) && sel.branch === t.branch && sel.effect === t.effect;
}

/**
 * «Входы на сцену» and «Выходы со сцены» of a scene (cards 6.16, 10.32): a row per plaque of the layer — the start of
 * the run and every scene whose reactions lead here; every target the reactions of the scene lead to — with the
 * events and their conditions under it.
 *
 * @param p - The scenario, the device and the scene.
 * @returns The two sections.
 */
export function SceneTransitions(p: {
  scenario: Scenario; device: Variant; scene: string;
  /** A row of «Выходы со сцены» selects the link of its first event, an event under it — that link (card 6.17). */
  onSelect?: (sel: Selection) => void;
  selection?: Selection | null;
}) {
  const { scenario: s, device: v } = p;
  const all = deviceTransitions(s, v).all;
  const entries = sceneEntries(all, p.scene, v.scenes.map((x) => x.id));
  const exits = sceneExits(all, p.scene);
  const start = v.start === p.scene;
  const titleOf = (id: string) => v.scenes.find((x) => x.id === id)?.title ?? id;
  return (
    <>
      <FormField label="Входы на сцену" hint="Сцены, реакции которых ведут сюда. Двойной клик по плашке входа на холсте открывает эту сцену">
        <div>
          {start && <Row icon="circle-play" title="Старт прогона" caption="Прогон начинается с этой сцены" />}
          {entries.map((en) => <Row key={en.from} icon="log-in" title={titleOf(en.from)} caption={eventsText(s, v, en.via)} />)}
          {!start && !entries.length && <Text variant="body-s">Входов нет: на сцену нельзя попасть</Text>}
        </div>
      </FormField>
      <FormField label="Выходы со сцены" hint="Выводятся из реакций «Перейти на сцену», «Завершить прогон» и «Провал» событий сцены">
        <div>
          {exits.map((ex) => {
            const pick = p.onSelect;
            const caption = pick && ex.via.length > 1
              ? ex.via.map((t, i) => {
                const c = transitionCondition(s, t);
                return (
                  <span key={i}>
                    {i > 0 && "; "}
                    <span
                      className={`tb-simed-exitevent${isExitSelected(p.selection, t) ? " is-selected" : ""}`}
                      role="button"
                      tabIndex={0}
                      onClick={(e) => { e.stopPropagation(); pick(exitSelection(v.id, t)); }}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); pick(exitSelection(v.id, t)); } }}
                    >
                      {`${transitionEvent(s, v, t)}${c ? ` — ${c}` : ""}`}
                    </span>
                  </span>
                );
              })
              : eventsText(s, v, ex.via);
            return (
              <Row
                key={JSON.stringify(ex.to)}
                icon={targetIcon(ex.to)}
                color={targetColor(ex.to)}
                title={targetTitle(v, ex.to)}
                caption={caption}
                selected={ex.via.some((t) => isExitSelected(p.selection, t))}
                onClick={pick ? () => pick(exitSelection(v.id, ex.via[0])) : undefined}
              />
            );
          })}
          {!exits.length && <Text variant="body-s">Выходов нет: со сцены нельзя уйти</Text>}
        </div>
      </FormField>
    </>
  );
}

/**
 * The heading of a pair of scenes: «Карточка документа ⇄ Подтверждение сохранения».
 *
 * @param v - The device.
 * @param a - A scene.
 * @param b - The other.
 * @returns The title.
 */
export function pairTitle(v: Variant, a: string, b: string): string {
  const t = (id: string) => v.scenes.find((x) => x.id === id)?.title ?? id;
  return `${t(a)} ⇄ ${t(b)}`;
}

/**
 * The panel of a pair of scenes selected on the map (card 10.33): a section per direction with the events that lead to
 * the other scene, their conditions, «иначе» or delay, and «Открыть …» — the canvas of the first scene with its entries
 * and exits.
 *
 * @param p - The scenario, the device, the pair, the heading and where «Открыть …» goes.
 * @returns The sections.
 */
export function PairPanel(p: { scenario: Scenario; device: Variant; a: string; b: string; onOpenScene: (scene: string) => void }) {
  const { scenario: s, device: v, a, b } = p;
  const all = deviceTransitions(s, v).all;
  const titleOf = (id: string) => v.scenes.find((x) => x.id === id)?.title ?? id;
  const part = (from: string, to: string) => {
    const list = all.filter((t) => t.from === from && "scene" in t.to && t.to.scene === to);
    if (!list.length) return null;
    return (
      <FormField label={`Из «${titleOf(from)}»`}>
        <div>
          {list.map((t, i) => (
            <Row key={i} icon="arrow-right" title={`${transitionEvent(s, v, t)} → «${titleOf(to)}»`} caption={transitionCondition(s, t) || "без условия"} />
          ))}
        </div>
      </FormField>
    );
  };
  return (
    <>
      {part(a, b)}
      {part(b, a)}
      <Text variant="caption" tone="muted">Переход задаёт реакция события: изменить его можно на сцене, в разделе «Выходы со сцены» или в инспекторе реакции.</Text>
      <div className="ou-stack ou-stack--row ou-stack--gap-2">
        <Button variant="ghost" size="s" leadingIcon={<Icon name="pencil" />} onClick={() => p.onOpenScene(a)}>{`Открыть «${titleOf(a)}»`}</Button>
      </div>
    </>
  );
}

/**
 * The heading of a link: ««Сохранить и закрыть» → Карточка · подтверждение» (card 6.17).
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param t - The transition.
 * @returns The title.
 */
export function exitTitle(s: Scenario, v: Variant, t: Transition): string {
  const src = t.source;
  const ev = src.kind === "zone" ? `«${src.title}»` : transitionEvent(s, v, t);
  return `${ev} → ${targetTitle(v, t.to)}`;
}

/**
 * The selection «Открыть реакцию» of a link opens: the event in the «Реакции» tab with the branch of the link, or the
 * menu placed on the scene for closing a menu.
 *
 * @param device - The device.
 * @param t - The transition.
 * @returns The selection.
 */
export function exitReactionSelection(device: string, t: Transition): Selection {
  const ev = eventOfTransition(t);
  if (ev === null) return { kind: "menuPlace", device, scene: t.from, menu: t.source.kind === "close" ? t.source.menu : "" };
  return { kind: "event", device, scene: t.from, event: eventKey(ev), ...(typeof t.branch === "number" ? { branch: t.branch } : {}) };
}

/**
 * The panel of a selected link (card 6.17): the event, the branch, the condition, the delay, where it leads;
 * «Открыть реакцию» and «Открыть сцену …».
 *
 * @param p - The scenario, the device, the transition and where the buttons go.
 * @returns The panel.
 */
export function ExitPanel(p: {
  scenario: Scenario; device: Variant; transition: Transition;
  onSelect: (sel: Selection) => void;
  onOpenScene: (scene: string) => void;
}) {
  const { scenario: s, device: v, transition: t } = p;
  const label = (x: string) => <Text variant="body-s" tone="muted">{x}</Text>;
  const value = (x: string) => <Text variant="body-s">{x}</Text>;
  const cond = t.branch === "otherwise" ? "иначе — ни одна ветка выше не выполнилась"
    : t.when !== undefined ? conditionText(s, t.when, t.source.kind === "field" ? t.source.field : undefined) : "без условия";
  const goto = "scene" in t.to ? t.to.scene : null;
  const edited = eventOfTransition(t) !== null;
  return (
    <>
      <div className="ou-lgrid ou-lgrid--gap-1" style={{ gridTemplateColumns: "auto minmax(0,1fr)", columnGap: "var(--ou-space-4)" }}>
        {label("Событие")}{value(transitionEvent(s, v, t))}
        {label("Ветка")}{value(t.branch === "otherwise" ? "Иначе" : String(t.branch + 1))}
        {label("Условие")}{value(cond)}
        {label("Задержка")}{value(t.delayMs ? delayText(t.delayMs) : "нет")}
        {label("Куда")}{value(targetTitle(v, t.to))}
      </div>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2 ou-stack--wrap">
        <Button variant="secondary" size="s" leadingIcon={<Icon name="zap" />} onClick={() => p.onSelect(exitReactionSelection(v.id, t))}>Открыть реакцию</Button>
        {goto && (
          <Button variant="ghost" size="s" leadingIcon={<Icon name="arrow-right" />} onClick={() => p.onOpenScene(goto)}>
            {`Открыть сцену «${targetTitle(v, t.to)}»`}
          </Button>
        )}
      </div>
      <Text variant="caption" tone="muted">
        {!edited
          ? "Связь выводится из реакции закрытия меню: изменить её можно в свойствах места меню."
          : goto
            ? "Связь выводится из реакции. Конец связи, перетащенный на другой выход, меняет сцену назначения в этой же реакции; Delete убирает реакцию «Перейти на сцену» из ветки, остальные реакции ветки остаются."
            : "Связь выводится из реакции. Её конец не переносится: это другая реакция. Delete убирает её из ветки, остальные реакции ветки остаются."}
      </Text>
    </>
  );
}
