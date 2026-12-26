/**
 * @module features/sim-editor/inspector/menu-panels
 * @description Menus in the inspector (plan Э7, task 5; decisions 58, 60; cards 7.3, 7.4, 7.7, 7.8).
 *
 * - The description (7.7): «Название», «Вид меню», «С последнего пункта на первый», «Вид выделения» — the frame of the
 *   player or the recolouring of the highlight by up to two pairs with «Допуск», then «Пункты» as cards with «Подпись»,
 *   «Клавиша доступа», «Подменю», «Реакции пункта» and «Убрать пункт», «Добавить пункт», «Где стоит».
 * - The place of a menu bar (7.3): «Описание» with «Открыть описание», «Рамки пунктов на скриншоте», «Расставить рамки»;
 *   every item with a submenu has «Открыть уровень» to the place of its level, or «Выбрать картинку» while it has none
 *   (decision 124).
 * - The place of a level (7.4): «Картинка уровня» with «Заменить», «Место и размер», «Реакции пунктов на этой сцене» —
 *   «по описанию» or «своя» with ↺, the card of the picked item with «Переопределить на этой сцене».
 * - The place of a context menu (7.8): «Открывается на» as chips, «Добавить объект» (7.12), «Картинка меню»,
 *   «Образец в редакторе: точка клика», the reactions of its items, «Открытие».
 * - On a scrolling element (18.10, decision 111) the menu acts on every row: the chip says «· все строки», the items'
 *   reactions are «на всех строках», «Своё у строк» lists the rows — zones inside the element — that override items,
 *   with «Переопределить у строки»; «Выделение строки» and «Открытие и закрытие» say how the player treats a row.
 */
import {
  Accordion, AccordionItem, Button, Card, FormField, IconButton, SegmentedControl, Select, Slider, Switch, Tag, Text,
} from "@skillum/ui-kit";
import { useState } from "react";
import type { Color, MenuDef, MenuPlace, Scenario, Scene } from "@shared/sim/contract";
import { DEFAULT_TOLERANCE } from "@shared/sim/recolor";
import { RECOLOR_PAIRS } from "@shared/sim/field-look";
import {
  addMenuItem, levelItems, MENU_KIND_TITLE, menuWhere, removeMenuItem, removeRow, setContextOn, setLevel, setMenuDef, setMenuItem, setOverride,
} from "../document/menus";
import { hasReactions } from "../document/reactions";
import type { Selection } from "../document/selection";
import { branchRows, eventSelection } from "../reactions/reactions-model";
import { contextObjectLabel, contextScroller } from "../tree/tree-model";
import { Icon } from "../window/icons";
import { CommitInput, NumberField } from "./fields";
import { ColorField, type Pipette } from "./look-fields";
import type { ApplyEdit } from "./object-panels";
import type { ApplyMerged } from "./scenario-panels";

/** The caption under the items of a description (card 7.7). */
const DESC_NOTE = "Меняется пункт или его реакция — меняется на всех сценах; на сцене реакцию пункта можно переопределить";
/** The note of an item without reactions. */
const NO_REACTIONS = "Реакций нет — пункт только закрывает меню";
/** The caption under the frames of a menu bar (card 7.3). */
const BAR_NOTE =
  "Рамки ставятся по пунктам описания; пункт без рамки — ошибка проверок. Alt или F10 ставит выделение на первый пункт, меню ещё не открыто";
/** The caption about closing a level (card 7.4). */
const CLOSE_NOTE = "Закрывает меню плеер: Esc — один уровень, Alt и клик вне картинок — всё меню; закрытие — лишний шаг, не промах";
/** The caption about where a context menu opens (card 7.8). */
const CONTEXT_NOTE =
  "В плеере картинка появляется у указателя, левым верхним углом в точке клика; не помещается в сцену — открывается в другую сторону, затем сдвигается внутрь";
/** The hint of «Открывается на» for any object (card 7.8). */
const ON_HINT = "Зона, место поля, элемент или вся сцена; правый клик по объекту открывает меню";
/** The hint of «Открывается на» on a scrolling element (card 18.10). */
const ON_SCROLL_HINT = "Меню на прокручиваемом элементе действует на все его строки. Открывается у указателя и ограничено краем сцены, а не рамкой";
/** The hint of «Своё у строк» (card 18.10). */
const ROWS_HINT = "Строка-зона внутри прокрутки переопределяет реакции пунктов; остальные строки ведут себя по месту на элементе";
/** «Выделение строки» (card 18.10; v2-design 1.4, decided at step 10). */
const ROW_FOCUS_TEXT = "Правый клик выделяет строку её видом в фокусе — «Своё изображение» в свойствах зоны. Нет своего изображения — строка не выделяется";
/** «Открытие» of a context menu (card 7.8). */
const OPEN_TEXT = "Правый клик — 1 шаг; Shift+F10 или клавиша меню на объекте в фокусе — 0,5, выделен первый пункт. Закрытие — лишний шаг";
/** «Открытие и закрытие» on a scrolling element (card 18.10). */
const OPEN_SCROLL_TEXT = "Правый клик — 1; Shift+F10 на строке в фокусе — 0,5. Колесо и любая прокрутка при открытом меню закрывают его — лишний шаг, 0,5";

/** A row «icon · text · meta · chevron» of «Где стоит». */
function WhereRow(p: { text: string; meta: string; onGo: () => void }) {
  return (
    <div className="tb-simed-routescene" role="button" tabIndex={0} onClick={p.onGo} onKeyDown={(e) => { if (e.key === "Enter") p.onGo(); }}>
      <Icon name="square-mouse-pointer" size={14} />
      <Text variant="body-s">{p.text}</Text>
      <span className="ou-grow" />
      <Text variant="caption" tone="muted">{p.meta}</Text>
      <Icon name="chevron-right" size={14} />
    </div>
  );
}

/** A row «⚡ text → » of the reactions of an item. */
function ReactionRow(p: { text: string; onGo?: () => void }) {
  return (
    <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
      <Icon name="zap" size={14} />
      <Text variant="body-s">{p.text}</Text>
      <span className="ou-grow" />
      {p.onGo && <IconButton icon={<Icon name="arrow-right" size={14} />} aria-label="Открыть во вкладке «Реакции»" title="Открыть во вкладке «Реакции»" size="xs" onClick={p.onGo} />}
    </div>
  );
}

/** Props of {@link MenuDescPanel}. */
export interface MenuDescPanelProps {
  scenario: Scenario;
  menu: MenuDef;
  apply: ApplyEdit;
  applyMerged: ApplyMerged;
  /** A row of «Где стоит»: the place on its scene. */
  onSelect: (sel: Selection) => void;
  /** «Реакции пункта»: the event in the «Реакции» tab, on a scene where the menu stands. */
  onOpenEvent?: (sel: Selection) => void;
  pipette?: Pipette;
}

/**
 * The description of a menu.
 *
 * @param p - The description and what applies a change.
 * @returns The fields.
 */
export function MenuDescPanel(p: MenuDescPanelProps) {
  const { scenario: s, menu: m, apply } = p;
  const where = menuWhere(s, m.id);
  const home = where[0];
  const sceneTitle = (device: string, scene: string) => s.variants.find((v) => v.id === device)?.scenes.find((x) => x.id === scene)?.title ?? scene;
  const drops = (s.menus ?? []).filter((x) => x.kind === "drop" && x.id !== m.id);
  const recolor = m.look?.recolor ?? [];
  const lookMode = recolor.length ? "recolor" : "frame";
  const setRecolor = (pairs: { from: Color; to: Color }[], label: string) =>
    apply(label, (d) => setMenuDef(d, m.id, { look: pairs.length ? { ...(m.look ?? {}), recolor: pairs } : null }));
  const [open, setOpen] = useState<string[]>([]);

  return (
    <>
      <FormField label="Название">
        <CommitInput value={m.title ?? m.id} label="Название" onCommit={(t) => { if (!t.trim()) return "Введите название"; apply("Переименовать меню", (d) => setMenuDef(d, m.id, { title: t })); return null; }} />
      </FormField>
      <FormField label="Вид меню">
        <SegmentedControl
          size="s"
          stretch
          aria-label="Вид меню"
          value={m.kind}
          items={(Object.keys(MENU_KIND_TITLE) as MenuDef["kind"][]).map((k) => ({ value: k, label: MENU_KIND_TITLE[k] }))}
          onChange={(k) => apply("Изменить вид меню", (d) => setMenuDef(d, m.id, { kind: k }))}
        />
      </FormField>
      {m.kind !== "bar" && (
        <Switch size="s" label="С последнего пункта на первый" checked={m.wrap === true} onChange={(e) => apply("С последнего пункта на первый", (d) => setMenuDef(d, m.id, { wrap: e.target.checked }))} />
      )}
      <FormField label="Вид выделения">
        <SegmentedControl
          size="s"
          stretch
          aria-label="Вид выделения"
          value={lookMode}
          items={[
            { value: "frame", label: "Рамка плеера" },
            { value: "recolor", label: "Перекраска" },
            { value: "image", label: "Изображение", disabled: true },
          ]}
          onChange={(v) => {
            if (v === "frame") setRecolor([], "Вид выделения: рамка плеера");
            else if (v === "recolor" && !recolor.length) setRecolor([{ ...RECOLOR_PAIRS.first }], "Вид выделения: перекраска");
          }}
        />
      </FormField>
      {lookMode === "recolor" && (
        <>
          {recolor.map((pair, i) => (
            <div key={i} className="tb-simed-recolor">
              <ColorField label={`Пара ${i + 1}: было`} value={pair.from} pipette={p.pipette} pipetteKey={`menu-${m.id}-${i}-from`} onChange={(c) => setRecolor(recolor.map((x, j) => (j === i ? { ...x, from: c } : x)), "Перекраска")} />
              <Icon name="arrow-right" size={14} />
              <ColorField label="стало" value={pair.to} onChange={(c) => setRecolor(recolor.map((x, j) => (j === i ? { ...x, to: c } : x)), "Перекраска")} />
              <span className="ou-grow" />
              <IconButton icon={<Icon name="x" size={14} />} aria-label="Убрать пару" title="Убрать пару" size="xs" onClick={() => setRecolor(recolor.filter((_, j) => j !== i), "Убрать пару перекраски")} />
            </div>
          ))}
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
            <span className="ou-grow" />
            <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} disabled={recolor.length >= 2} onClick={() => setRecolor([...recolor, { ...RECOLOR_PAIRS.next }], "Добавить пару перекраски")}>Пара</Button>
          </div>
          <Slider
            label="Допуск"
            min={0}
            max={100}
            value={m.look?.tolerance ?? DEFAULT_TOLERANCE}
            onChange={(v) => p.applyMerged("Допуск перекраски", (d) => setMenuDef(d, m.id, { look: { ...(m.look ?? {}), tolerance: v as number } }), `tolerance-${m.id}`)}
          />
        </>
      )}
      <h3 className="ou-text ou-text--heading-s">Пункты</h3>
      <Accordion variant="plain" type="multiple" value={open} onChange={(v) => setOpen(Array.isArray(v) ? v : [v])}>
        {m.items.map((it) => {
          const sub = it.submenu ? s.menus?.find((x) => x.id === it.submenu) : undefined;
          const event = home ? eventSelection(home.device, home.scene, { menu: m.id, item: it.id }) : null;
          const sc = home ? s.variants.find((v) => v.id === home.device)?.scenes.find((x) => x.id === home.scene) : undefined;
          const has = sc ? hasReactions(sc, { menu: m.id, item: it.id }, s) : (it.branches?.length ?? 0) > 0 || it.otherwise !== undefined;
          const subtitle = [it.key ? `клавиша «${it.key}»` : "", sub ? `подменю «${sub.title ?? sub.id}»` : ""].filter(Boolean).join(" · ");
          return (
            <AccordionItem key={it.id} value={it.id} title={it.title} subtitle={subtitle || undefined}>
              <div className="ou-formgroup ou-formgroup--one">
                <FormField label="Подпись">
                  <CommitInput value={it.title} label="Подпись" onCommit={(t) => { if (!t.trim()) return "Введите подпись"; apply("Подпись пункта", (d) => setMenuItem(d, m.id, it.id, { title: t })); return null; }} />
                </FormField>
                <FormField label="Клавиша доступа">
                  <CommitInput
                    value={it.key ?? ""}
                    label="Клавиша доступа"
                    placeholder="—"
                    width={72}
                    onCommit={(k) => { if ([...k.trim()].length > 1) return "Одна буква"; apply("Клавиша доступа", (d) => setMenuItem(d, m.id, it.id, { key: k })); return null; }}
                  />
                </FormField>
                {m.kind !== "context" && (
                  <FormField label="Подменю" hint="Выпадающее меню этого описания; раскрывается кликом, ↓, Enter, → или клавишей доступа">
                    <Select
                      size="s"
                      fullWidth
                      aria-label="Подменю"
                      value={it.submenu ?? ""}
                      options={[{ value: "", label: "нет" }, ...drops.map((x) => ({ value: x.id, label: x.title ?? x.id }))]}
                      onChange={(v) => apply("Подменю пункта", (d) => setMenuItem(d, m.id, it.id, { submenu: v }))}
                    />
                  </FormField>
                )}
                <FormField label="Реакции пункта">
                  {has
                    ? <ReactionRow text={it.title} onGo={event && p.onOpenEvent ? () => p.onOpenEvent!(event) : undefined} />
                    : <Text variant="body-s" tone="muted">{NO_REACTIONS}</Text>}
                  {!has && !it.submenu && (
                    <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
                      <Button
                        variant="ghost"
                        size="s"
                        leadingIcon={<Icon name="plus" />}
                        disabled={!event || !p.onOpenEvent}
                        title={event ? undefined : "Сначала поставьте меню на сцену"}
                        onClick={() => { if (event) p.onOpenEvent?.(event); }}
                      >
                        Добавить реакцию
                      </Button>
                    </div>
                  )}
                </FormField>
                <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
                  <Button variant="ghost" size="s" leadingIcon={<Icon name="trash-2" />} onClick={() => apply("Убрать пункт", (d) => removeMenuItem(d, m.id, it.id))}>Убрать пункт</Button>
                </div>
              </div>
            </AccordionItem>
          );
        })}
      </Accordion>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Button
          variant="ghost"
          size="s"
          leadingIcon={<Icon name="plus" />}
          onClick={() => {
            const r = addMenuItem(s, m.id);
            if (!r) return;
            apply("Добавить пункт", () => r.scenario);
            setOpen((o) => [...o, r.id]);
          }}
        >
          Добавить пункт
        </Button>
      </div>
      <h3 className="ou-text ou-text--heading-s">Где стоит</h3>
      {where.length ? (
        <div className="ou-stack ou-stack--gap-0">
          {where.map((w) => {
            const sc = s.variants.find((v) => v.id === w.device)?.scenes.find((x) => x.id === w.scene);
            const place = sc?.menus?.find((x) => x.menu === w.place);
            return (
              <WhereRow
                key={`${w.device}/${w.scene}/${w.level ?? ""}`}
                text={sceneTitle(w.device, w.scene)}
                meta={placeMeta(s, m, place, w.level)}
                onGo={() => p.onSelect(w.level ? { kind: "menuLevel", device: w.device, scene: w.scene, menu: w.place, level: w.level } : { kind: "menuPlace", device: w.device, scene: w.scene, menu: w.place })}
              />
            );
          })}
        </div>
      ) : <Text variant="body-s" tone="muted">Не стоит ни на одной сцене</Text>}
      <Text variant="caption" tone="muted">{DESC_NOTE}</Text>
    </>
  );
}

/**
 * The meta of a row of «Где стоит»: frames drawn of the items, own reactions, the object of a context menu.
 *
 * @param s - The scenario.
 * @param m - The description.
 * @param place - The place on the scene.
 * @param level - The level holding the description, if it stands as one.
 * @returns The text.
 */
function placeMeta(_s: Scenario, m: MenuDef, place: MenuPlace | undefined, level?: string): string {
  if (!place) return "";
  const frames = level ? place.levels?.find((l) => l.item === level)?.items ?? [] : m.kind === "context" ? place.levels?.find((l) => l.item === m.id)?.items ?? [] : place.items ?? [];
  const own = Object.keys(place.override ?? {}).filter((k) => m.items.some((it) => it.id === k)).length;
  const parts = [`рамок ${frames.length} из ${m.items.length}`];
  if (own) parts.push(own === 1 ? "один пункт свой" : `своих ${own}`);
  return parts.join(" · ");
}

/** Props of the panels of a place. */
export interface MenuPlacePanelProps {
  scenario: Scenario;
  device: string;
  scene: Scene;
  place: MenuPlace;
  apply: ApplyEdit;
  onSelect: (sel: Selection) => void;
  onOpenEvent?: (sel: Selection) => void;
  /** «Расставить рамки» of the place itself (`level` absent) or of a level (card 7.5). */
  onPick?: (level?: string) => void;
  /** «Заменить» or «Выбрать картинку» of a level: the gallery picks the image; the level is new when it has none. */
  onPickImage?: (level: string) => void;
  /** «Вырезать фрагмент» of the picture of a level (card 12.14). */
  onFragment?: (level: string) => void;
  /** «Добавить объект» of a context menu (card 7.12). */
  onAddObject?: (at: { x: number; y: number }) => void;
  /** «Переопределить у строки» of a context menu on a scrolling element (card 18.10): the rows and their items. */
  onAddRow?: (at: { x: number; y: number }) => void;
}

/** «Описание» with «Открыть описание». */
function DescRow(p: { def: MenuDef; onSelect: (sel: Selection) => void }) {
  return (
    <FormField label="Описание">
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
        <Text variant="body-s">{`${p.def.title ?? p.def.id} · пунктов ${p.def.items.length}`}</Text>
        <span className="ou-grow" />
        <Button variant="ghost" size="s" leadingIcon={<Icon name="arrow-right" />} onClick={() => p.onSelect({ kind: "menu", menu: p.def.id })}>Открыть описание</Button>
      </div>
    </FormField>
  );
}

/**
 * The reactions of the items of a level on this scene: «по описанию», or «своя» with «Вернуть как в описании».
 *
 * @param p - The items, the place and what applies a change.
 * @returns The table and the card of the picked item.
 */
function ItemReactions(p: MenuPlacePanelProps & { items: { id: string; title: string }[]; label?: string }) {
  const { place, device, scene } = p;
  const [picked, setPicked] = useState<string | null>(null);
  const cur = p.items.find((it) => it.id === picked) ?? p.items.find((it) => place.override?.[it.id]) ?? p.items[0];
  const descOf = (item: string) => (p.scenario.menus ?? []).find((m) => m.items.some((it) => it.id === item));
  return (
    <>
      <FormField label={p.label ?? "Реакции пунктов на этой сцене"}>
        <div className="ou-stack ou-stack--gap-0">
          {p.items.map((it) => (
            <div key={it.id} className={`tb-simed-routescene${cur?.id === it.id ? " is-selected" : ""}`} role="button" tabIndex={0} onClick={() => setPicked(it.id)} onKeyDown={(e) => { if (e.key === "Enter") setPicked(it.id); }}>
              <Text variant="body-s">{it.title}</Text>
              <span className="ou-grow" />
              {place.override?.[it.id] ? (
                <>
                  <Tag tone="accent" size="s">своя</Tag>
                  <IconButton
                    icon={<Icon name="rotate-ccw" size={14} />}
                    aria-label="Вернуть как в описании"
                    title="Вернуть как в описании"
                    size="xs"
                    onClick={(e) => { e.stopPropagation(); p.apply("Вернуть реакцию как в описании", (d) => setOverride(d, device, scene.id, place.menu, it.id, null)); }}
                  />
                </>
              ) : <Text variant="body-s" tone="muted">по описанию</Text>}
            </div>
          ))}
        </div>
      </FormField>
      {cur && (
        <FormField label={`Пункт «${cur.title}»`}>
          {place.override?.[cur.id] ? (
            <ReactionRow text="Своя реакция на этой сцене" onGo={p.onOpenEvent ? () => p.onOpenEvent!(eventSelection(device, scene.id, { place: place.menu, item: cur.id })) : undefined} />
          ) : (
            <>
              {hasReactions(scene, { menu: descOf(cur.id)?.id ?? "", item: cur.id }, p.scenario)
                ? <ReactionRow text="По описанию" onGo={p.onOpenEvent ? () => p.onOpenEvent!(eventSelection(device, scene.id, { menu: descOf(cur.id)!.id, item: cur.id })) : undefined} />
                : <Text variant="body-s" tone="muted">{NO_REACTIONS}</Text>}
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
                <Button
                  variant="ghost"
                  size="s"
                  leadingIcon={<Icon name="pencil" />}
                  onClick={() => {
                    const desc = descOf(cur.id)?.items.find((it) => it.id === cur.id);
                    const own = { ...(desc?.branches ? { branches: desc.branches } : { branches: [] }), ...(desc?.otherwise ? { otherwise: desc.otherwise } : {}) };
                    p.apply("Переопределить на этой сцене", (d) => setOverride(d, device, scene.id, place.menu, cur.id, own));
                    p.onOpenEvent?.(eventSelection(device, scene.id, { place: place.menu, item: cur.id }));
                  }}
                >
                  Переопределить на этой сцене
                </Button>
              </div>
            </>
          )}
        </FormField>
      )}
    </>
  );
}

/**
 * The place of a menu bar or of a context menu on a scene.
 *
 * @param p - The place.
 * @returns The fields.
 */
export function MenuPlacePanel(p: MenuPlacePanelProps) {
  const { scenario: s, place } = p;
  const def = s.menus?.find((m) => m.id === place.menu);
  if (!def) return null;
  if (def.kind === "context") return <ContextPlace {...p} def={def} />;
  const frames = new Set((place.items ?? []).map((f) => f.item));
  return (
    <>
      <DescRow def={def} onSelect={p.onSelect} />
      <FormField label="Рамки пунктов на скриншоте">
        <div className="ou-stack ou-stack--gap-0">
          {def.items.map((it) => {
            const level = it.submenu ? place.levels?.find((l) => l.item === it.id) : undefined;
            return (
              <div key={it.id} className="tb-simed-routescene">
                <Text variant="body-s">{it.title}</Text>
                <span className="ou-grow" />
                {it.submenu && (level
                  ? <Button variant="ghost" size="s" leadingIcon={<Icon name="arrow-right" />} onClick={() => p.onSelect({ kind: "menuLevel", device: p.device, scene: p.scene.id, menu: place.menu, level: it.id })}>Открыть уровень</Button>
                  : <Button variant="ghost" size="s" leadingIcon={<Icon name="image" />} disabled={!p.onPickImage} onClick={() => p.onPickImage?.(it.id)}>Выбрать картинку</Button>)}
                {frames.has(it.id) ? <Tag tone="success" size="s">нарисована</Tag> : <Tag tone="warning" size="s">нет рамки</Tag>}
              </div>
            );
          })}
        </div>
      </FormField>
      <Text variant="caption" tone="muted">{BAR_NOTE}</Text>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Button variant="secondary" size="s" leadingIcon={<Icon name="square-dashed-mouse-pointer" />} disabled={!p.onPick || !def.items.length} onClick={() => p.onPick?.()}>Расставить рамки</Button>
      </div>
    </>
  );
}

/**
 * The place of a context menu.
 *
 * @param p - The place and its description.
 * @returns The fields.
 */
function ContextPlace(p: MenuPlacePanelProps & { def: MenuDef }) {
  const { scenario: s, place, def, device, scene } = p;
  const root = place.levels?.find((l) => l.item === def.id);
  const media = root ? s.media.find((m) => m.id === root.media) : undefined;
  const scrollIcon = (o: string) => { const e = contextScroller(scene, o); return e ? (e.scroll === "x" ? "arrow-left-right" : "arrow-down-up") : undefined; };
  const scroll = (place.on ?? []).some((o) => contextScroller(scene, o) !== undefined);
  return (
    <>
      <DescRow def={def} onSelect={p.onSelect} />
      <FormField label="Открывается на" hint={scroll ? ON_SCROLL_HINT : ON_HINT}>
        <div className="ou-stack ou-stack--row ou-stack--gap-1 ou-stack--wrap">
          {(place.on ?? []).map((o) => (
            <span key={o} className="ou-chip ou-chip--s ou-chip--removable">
              <span className="ou-chip__icon"><Icon name={scrollIcon(o) ?? "mouse-pointer-click"} size={14} /></span>
              <span className="ou-chip__label">{contextObjectLabel(s, scene, o)}</span>
              <button type="button" className="ou-chip__close" aria-label="Убрать объект" onClick={() => p.apply("Убрать объект меню", (d) => setContextOn(d, device, scene.id, place.menu, (place.on ?? []).filter((x) => x !== o)))}>
                <Icon name="x" size={10} />
              </button>
            </span>
          ))}
        </div>
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Button
            variant="ghost"
            size="s"
            leadingIcon={<Icon name="plus" />}
            disabled={!p.onAddObject}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); p.onAddObject?.({ x: r.left, y: r.bottom + 4 }); }}
          >
            Добавить объект
          </Button>
        </div>
      </FormField>
      <FormField label="Картинка меню">
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
          {media ? <img className="tb-simed-thumb" src={media.file} alt="" /> : <Icon name="square-mouse-pointer" size={16} />}
          <div className="ou-stack ou-stack--gap-0">
            <Text variant="body-s">{media?.title ?? "Картинки нет"}</Text>
            {media && <Text variant="caption" tone="muted">{`${media.w} × ${media.h}`}</Text>}
          </div>
        </div>
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Button variant="secondary" size="s" leadingIcon={<Icon name="replace" />} disabled={!p.onPickImage} onClick={() => p.onPickImage?.(def.id)}>Заменить</Button>
        </div>
      </FormField>
      {root && (
        <FormField label="Образец в редакторе: точка клика">
          <div className="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-1">
            <NumberField value={root.x} label="X точки клика" prefix="X" onCommit={(x) => p.apply("Точка образца", (d) => setLevel(d, device, scene.id, place.menu, def.id, { x }))} />
            <NumberField value={root.y} label="Y точки клика" prefix="Y" onCommit={(y) => p.apply("Точка образца", (d) => setLevel(d, device, scene.id, place.menu, def.id, { y }))} />
          </div>
        </FormField>
      )}
      <Text variant="caption" tone="muted">{CONTEXT_NOTE}</Text>
      <ItemReactions {...p} items={def.items} label={scroll ? "Реакции пунктов на всех строках" : undefined} />
      {root && (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Button variant="secondary" size="s" leadingIcon={<Icon name="square-dashed-mouse-pointer" />} disabled={!p.onPick || !def.items.length} onClick={() => p.onPick?.(def.id)}>Расставить рамки</Button>
        </div>
      )}
      {scroll && <RowOverrides {...p} def={def} />}
      {scroll && (
        <FormField label="Выделение строки">
          <Text variant="body-s">{ROW_FOCUS_TEXT}</Text>
        </FormField>
      )}
      <FormField label={scroll ? "Открытие и закрытие" : "Открытие"}>
        <Text variant="body-s">{scroll ? OPEN_SCROLL_TEXT : OPEN_TEXT}</Text>
      </FormField>
    </>
  );
}

/**
 * «Своё у строк» of a context menu on a scrolling element (card 18.10): a card per row — a zone inside the element —
 * with the items it overrides, their reactions in words and the way to the «Реакции» tab; «Переопределить у строки».
 *
 * @param p - The place and its description.
 * @returns The field.
 */
function RowOverrides(p: MenuPlacePanelProps & { def: MenuDef }) {
  const { scenario: s, place, def, device, scene } = p;
  const v = s.variants.find((x) => x.id === device);
  const items = def.items.filter((it) => it.submenu === undefined);
  const lines = (r: Parameters<typeof branchRows>[3]) => {
    const rows = branchRows(s, v, scene, r, false);
    if (!rows.length) return [NO_REACTIONS];
    return rows.map((rx) => {
      const acts = rx.acts.join(", ");
      const text = rx.cond ? `Если ${rx.cond}: ${acts}` : rx.mark?.tip === "Иначе" ? `Иначе: ${acts}` : acts;
      return text.replace(/^./, (c) => c.toUpperCase());
    });
  };
  return (
    <FormField label="Своё у строк" hint={ROWS_HINT}>
      <div className="ou-stack ou-stack--gap-1">
        {Object.entries(place.rows ?? {}).map(([row, own]) => {
          const z = (scene.zones ?? []).find((x) => x.id === row);
          const overridden = items.filter((it) => own[it.id]);
          return (
            <Card key={row} variant="outlined" size="sm">
              <div className="ou-card__header">
                <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
                  <Icon name="mouse-pointer-click" size={14} />
                  <Text variant="body-s" weight="semibold">{`Строка «${z?.title ?? row}»`}</Text>
                  <span className="ou-grow" />
                  <IconButton icon={<Icon name="x" size={14} />} aria-label="Убрать переопределение" title="Убрать переопределение" size="xs" onClick={() => p.apply("Убрать переопределение у строки", (d) => removeRow(d, device, scene.id, place.menu, row))} />
                </div>
              </div>
              <div className="ou-card__body">
                <div className="ou-stack ou-stack--gap-1">
                  {overridden.map((it) => (
                    <div key={it.id} className="ou-stack ou-stack--gap-0">
                      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
                        <Text variant="body-s" weight="semibold">{it.title}</Text>
                        <span className="ou-grow" />
                        {p.onOpenEvent && <IconButton icon={<Icon name="arrow-right" size={14} />} aria-label="Открыть во вкладке «Реакции»" title="Открыть во вкладке «Реакции»" size="xs" onClick={() => p.onOpenEvent!(eventSelection(device, scene.id, { place: place.menu, item: it.id, row }))} />}
                      </div>
                      {lines(own[it.id]).map((t, i) => <Text key={i} variant="body-s">{t}</Text>)}
                    </div>
                  ))}
                  {overridden.length < items.length && <Text variant="caption" tone="muted">Остальные пункты — как на всех строках</Text>}
                </div>
              </div>
            </Card>
          );
        })}
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Button
            variant="ghost"
            size="s"
            leadingIcon={<Icon name="plus" />}
            disabled={!p.onAddRow}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); p.onAddRow?.({ x: r.left, y: r.bottom + 4 }); }}
          >
            Переопределить у строки
          </Button>
        </div>
      </div>
    </FormField>
  );
}

/** Props of {@link MenuLevelPanel}. */
export type MenuLevelPanelProps = MenuPlacePanelProps & { level: string };

/**
 * An expanded level of a menu place (card 7.4).
 *
 * @param p - The place and the level.
 * @returns The fields.
 */
export function MenuLevelPanel(p: MenuLevelPanelProps) {
  const { scenario: s, place, device, scene } = p;
  const lvl = place.levels?.find((l) => l.item === p.level);
  const opener = (s.menus ?? []).flatMap((m) => m.items).find((it) => it.id === p.level);
  const def = opener?.submenu ? s.menus?.find((m) => m.id === opener.submenu) : undefined;
  if (!lvl || !def) return null;
  const media = s.media.find((m) => m.id === lvl.media);
  const items = levelItems(s, place.menu, p.level);
  return (
    <>
      <DescRow def={def} onSelect={p.onSelect} />
      <FormField label="Картинка уровня">
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
          {media && <img className="tb-simed-thumb" src={media.file} alt="" />}
          <div className="ou-stack ou-stack--gap-0">
            <Text variant="body-s">{media?.title ?? lvl.media}</Text>
            {media && <Text variant="caption" tone="muted">{`${media.w} × ${media.h}`}</Text>}
          </div>
        </div>
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--wrap">
          <Button variant="secondary" size="s" leadingIcon={<Icon name="replace" />} disabled={!p.onPickImage} onClick={() => p.onPickImage?.(p.level)}>Заменить</Button>
          <Button variant="ghost" size="s" leadingIcon={<Icon name="crop" />} disabled={!media || !p.onFragment} onClick={() => p.onFragment?.(p.level)}>Вырезать фрагмент</Button>
        </div>
      </FormField>
      <FormField label="Место и размер">
        <div className="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-1">
          <NumberField value={lvl.x} label="X" prefix="X" onCommit={(x) => p.apply("Сдвинуть уровень меню", (d) => setLevel(d, device, scene.id, place.menu, p.level, { x }))} />
          <NumberField value={lvl.y} label="Y" prefix="Y" onCommit={(y) => p.apply("Сдвинуть уровень меню", (d) => setLevel(d, device, scene.id, place.menu, p.level, { y }))} />
        </div>
      </FormField>
      <ItemReactions {...p} items={items} />
      <Text variant="caption" tone="muted">{CLOSE_NOTE}</Text>
      <div className="ou-stack ou-stack--gap-1">
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Button variant="secondary" size="s" leadingIcon={<Icon name="square-dashed-mouse-pointer" />} disabled={!p.onPick || !items.length} onClick={() => p.onPick?.(p.level)}>Расставить рамки</Button>
        </div>
        <Text variant="caption" tone="muted">Или двойной клик по картинке уровня на холсте</Text>
      </div>
    </>
  );
}

/** Props of {@link MenuPickPanel}. */
export interface MenuPickPanelProps {
  scenario: Scenario;
  scene: Scene;
  menu: string;
  /** The level, or the menu id for the root of a context menu; absent — the frames on the screenshot. */
  level?: string;
  item: string | null;
  edit: boolean;
  /** A row picked: draw its frame, or select it for edits. */
  onPick: (item: string, edit: boolean) => void;
  /** × of a row: «Убрать рамку». */
  onRemove: (item: string) => void;
  /** «Готово (Enter)». */
  onDone: () => void;
}

/**
 * «Расставить рамки» (cards 7.5, 7.9): the items of the description in order with the state of their frames and the
 * action of the row, the hint of the mode and «Готово (Enter)».
 *
 * @param p - The level and the pick.
 * @returns The fields.
 */
export function MenuPickPanel(p: MenuPickPanelProps) {
  const place = p.scene.menus?.find((x) => x.menu === p.menu);
  const items = levelItems(p.scenario, p.menu, p.level);
  const frames = new Set((p.level ? place?.levels?.find((l) => l.item === p.level)?.items ?? [] : place?.items ?? []).map((f) => f.item));
  const cur = items.find((it) => it.id === p.item);
  const hint = !cur
    ? "У всех пунктов есть рамки. Клик по рамке на картинке или по строке выделяет её для правки"
    : p.edit
      ? `Рамка пункта «${cur.title}» выделена: тяните её, чтобы сдвинуть, за маркеры — чтобы изменить размер; стрелки — на 1 px, с Shift — на 10 px. Delete или × в строке убирает рамку, пункт остаётся без неё`
      : `Тяните по картинке${p.level ? " уровня" : ""} рамку пункта «${cur.title}»; когда она готова, выделение переходит к следующему пункту без рамки (Tab — то же вручную). Клик по рамке на картинке или по строке с рамкой выделяет её для правки${p.level ? ". Рамка в пределах картинки уровня" : ""}`;
  return (
    <>
      <FormField label="Рамки пунктов описания">
        <div className="ou-stack ou-stack--gap-0">
          {items.map((it) => {
            const has = frames.has(it.id);
            const isCur = it.id === p.item;
            const [icon, tone, text] = isCur ? (p.edit ? ["square-dashed-mouse-pointer", "accent", "выделена"] : ["pencil", "accent", "рисуется"]) : has ? ["circle-check", "success", "рамка есть"] : ["circle-dashed", "muted", "рамки нет"];
            return (
              <div
                key={it.id}
                className={`tb-simed-routescene${isCur ? " is-selected" : ""}`}
                role="button"
                tabIndex={0}
                onClick={() => p.onPick(it.id, has)}
                onKeyDown={(e) => { if (e.key === "Enter") p.onPick(it.id, has); }}
              >
                <span className={`tb-simed-pickstate tb-simed-pickstate--${tone}`}><Icon name={icon} size={14} /></span>
                <Text variant="body-s" weight={isCur ? "semibold" : undefined}>{it.title}</Text>
                <span className="ou-grow" />
                <Text variant="body-s" tone="muted">{text}</Text>
                {!(isCur && !p.edit) && (has
                  ? <IconButton icon={<Icon name="x" size={14} />} aria-label="Убрать рамку" title="Убрать рамку" size="xs" onClick={(e) => { e.stopPropagation(); p.onRemove(it.id); }} />
                  : <IconButton icon={<Icon name="square-dashed-mouse-pointer" size={14} />} aria-label="Нарисовать рамку" title="Нарисовать рамку" size="xs" onClick={(e) => { e.stopPropagation(); p.onPick(it.id, false); }} />)}
              </div>
            );
          })}
        </div>
      </FormField>
      <Text variant="caption" tone="muted">{hint}</Text>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Button variant="primary" size="s" leadingIcon={<Icon name="check" />} onClick={p.onDone}>Готово (Enter)</Button>
      </div>
    </>
  );
}
