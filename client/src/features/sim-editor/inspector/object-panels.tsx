/**
 * @module features/sim-editor/inspector/object-panels
 * @description The properties of a zone (cards 4.2, 4.3, 4.6, 4.7) and of an element (4.4, 4.5) in the inspector
 * (plan Э3, task 7). A zone: «Основное» with «Название», «Принадлежит элементу», «Форма», the frame or the vertices,
 * «Скругление углов», «Вехи маршрутов», «Действие» and «Скрыто»; «Реакции»; «Подсказка». An element: «Изображение»
 * with «Заменить» and «Вырезать фрагмент» (card 12.14), «Место и размер», «Скрыто», «Тень», «Что на него влияет». A zone of Р2 (plan Э7, task 3; card 7.6)
 * adds «Оценка» — «Цена клика» — and «Клавиатура» — «Вид в фокусе». Every change is one named command of the
 * document. What the later stages own stands in place, unavailable (Э2-9, Э3-12): the reactions tab (Э4), the routes
 * (Э7–Э8). Labels and hints are those of the accepted wireframe.
 *
 * Step 10 (cards 18.2–18.4): a scrolling element shows its panorama — the name, the size, the tiles — with «Заменить
 * панораму» and «Собрать панораму…», «Прокрутка: Нет / По вертикали / По горизонтали», the frame as the window of the
 * scroll, «Положение при первом показе» and the zones inside; a plain element offers the same axis choice and warns when
 * its image is not longer than the frame. A zone inside a panorama «Лежит в элементе»: its coordinates are panorama
 * pixels, and the hint names the positions at which the frame shows it whole.
 */
import {
  Accordion, AccordionItem, Button, FileItem, FormField, IconButton, ModalDialog, SegmentedControl, Select, Switch, Text, Textarea,
} from "@skillum/ui-kit";
import type { ScrollAxis } from "@shared/sim/contract";
import { isScrolling, isShortScroll, maxScroll, panoramaOf } from "@shared/sim/scroll";
import {
  AXIS_LOCKED_TIP, axisChangeable, placeZoneIn, SCROLL_AXIS_LABELS, setScrollAxis, setScrollStart, UNSCROLL_QUESTION, wholeRange, zonesIn,
} from "../document/scroll-objects";
import { useEffect, useState } from "react";
import type { Box, Point, Scenario, Scene, Variant, Zone, ZoneAction } from "@shared/sim/contract";
import { actionCost } from "@shared/sim/costs";
import { isPolygon } from "../canvas/gesture";
import { MIN_VERTICES, removeVertex } from "../canvas/geometry";
import {
  frameOf, isSceneShot, setFrame, setHidden, setShadow, setZonePoints, setZoneProps, setZoneRadius, setZoneShape,
} from "../document/objects";
import type { Selection } from "../document/selection";
import { eventOfSource, eventSelection, sourceSelection } from "../reactions/reactions-model";
import { Icon } from "../window/icons";
import {
  ACTION_TITLE, NO_AFFECTS, NO_MILESTONES, affectsOf, milestoneText, zoneEvents, zoneMilestones, type ReactionSource,
} from "./facts";
import { CommitInput, FrameFields, NumberField } from "./fields";
import { PriceField } from "./cost-fields";

/** Applies one named change of the document. */
export type ApplyEdit = (label: string, run: (s: Scenario) => Scenario | null) => void;

/** The hint of «Скрыто» of a zone. */
const ZONE_HIDDEN_DESC = "Скрытая зона не видна участнику и не ловит клики; показать её может реакция";
/** The hint of «Скрыто» of an element. */
const ELEMENT_HIDDEN_DESC = "Скрытый элемент не виден участнику, пока его не покажет реакция";
/** The hint of «Тень». */
const SHADOW_DESC = "Окно или меню поверх скриншота отбрасывает тень. Какую — задаёт «Вид информационной системы › Тень элементов»";
/** The hint of a zone of the scene itself. */
const OWN_ZONE_DESC = "Зона на сцене сама. Привяжите к элементу — окну или диалогу, — чтобы она двигалась и скрывалась вместе с ним";
/** The tip of a link to a stage not built yet. */
const LATER = "Появится на следующих этапах редактора";

/**
 * The hint of a zone bound to an element (card 4.6).
 *
 * @param element - The element id.
 * @returns The hint.
 */
const boundZoneDesc = (element: string) =>
  `Зона двигается, показывается и скрывается вместе с элементом «${element}». Если элемент удалить, зона удалится с ним`;

/** The shapes of «Форма» in the order of the wireframe. */
const SHAPES = [
  { value: "rect", icon: "square", ariaLabel: "Прямоугольник" },
  { value: "ellipse", icon: "circle", ariaLabel: "Эллипс" },
  { value: "polygon", icon: "pentagon", ariaLabel: "Многоугольник" },
] as const;

/** A row «icon · text · arrow». */
export function LinkRow(p: { icon?: string; text: string; arrowLabel: string; onGo?: () => void }) {
  return (
    <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
      {p.icon && <Icon name={p.icon} size={14} />}
      <Text variant="body-s">{p.text}</Text>
      <span className="ou-grow" />
      <IconButton
        icon={<Icon name="arrow-right" size={14} />}
        aria-label={p.arrowLabel}
        title={p.onGo ? p.arrowLabel : LATER}
        size="xs"
        disabled={!p.onGo}
        onClick={p.onGo}
      />
    </div>
  );
}

/** Props of {@link ZonePanel}. */
export interface ZonePanelProps {
  scenario: Scenario;
  variant: Variant;
  scene: Scene;
  zone: Zone;
  /** The selected vertex of a polygon. */
  vertex: number | null;
  apply: ApplyEdit;
  /** «Добавить реакцию» and the arrow of an event: the event in the «Реакции» tab (card 6.1). */
  onOpenEvent?: (sel: Selection) => void;
  /** «Цены действий в настройках сценария» (card 7.6). */
  onGoCosts?: () => void;
  /** «Своё изображение» of «Вид в фокусе»: the gallery picks the image. */
  onPickFocus?: () => void;
  /** The scroll positions the canvas shows on this scene, by element id (step 10). */
  scrollPos?: Readonly<Record<string, number>>;
}

/** The hint of «Цена клика» (card 7.6). */
const ZONE_COST_DESC =
  "Сколько стоит клик по этой зоне при оценке эффективности: прогон сравнивают с самым дешёвым маршрутом до цели. Пусто — цена клика из настроек сценария. С клавиатуры зона стоит как нажатие клавиши";
/** The hint of «Вид в фокусе» (card 7.6). */
const FOCUS_LOOK_DESC = "Как зона выглядит, когда до неё дошли клавишей Tab. По умолчанию — рамка фокуса из «Вида информационной системы»";

/**
 * The vertices of a polygon zone as rows of two fields, with «Убрать вершину» from four vertices up (decision 79).
 *
 * @param p - The points and what applies a change.
 * @returns The field.
 */
function VertexRows(p: { points: Point[]; vertex: number | null; onPoints: (pts: Point[], label: string) => void }) {
  const min = p.points.length <= MIN_VERTICES;
  const set = (i: number, axis: 0 | 1, n: number) => {
    const pts = p.points.map((q) => [q[0], q[1]] as Point);
    pts[i][axis] = n;
    p.onPoints(pts, "Переместить вершину");
  };
  return (
    <FormField label="Вершины" hint={min ? "У зоны не может быть меньше трёх вершин" : undefined}>
      <div
        className="ou-lgrid ou-lgrid--gap-1"
        style={{ gridTemplateColumns: `auto minmax(0,1fr) minmax(0,1fr)${min ? "" : " auto"}`, alignItems: "center" }}
      >
        {p.points.map((pt, i) => (
          <VertexRow key={i} index={i} point={pt} active={i === p.vertex} min={min} onSet={set} onRemove={() => {
            const next = removeVertex(p.points, i);
            if (next) p.onPoints(next, "Удалить вершину");
          }} />
        ))}
      </div>
    </FormField>
  );
}

/** One vertex row. */
function VertexRow(p: { index: number; point: Point; active: boolean; min: boolean; onSet: (i: number, axis: 0 | 1, n: number) => void; onRemove: () => void }) {
  const n = p.index + 1;
  return (
    <>
      <Text variant="body-s" tone={p.active ? undefined : "muted"}>{String(n)}</Text>
      <NumberField value={p.point[0]} label={`X вершины ${n}`} prefix="X" onCommit={(v) => p.onSet(p.index, 0, v)} />
      <NumberField value={p.point[1]} label={`Y вершины ${n}`} prefix="Y" onCommit={(v) => p.onSet(p.index, 1, v)} />
      {!p.min && <IconButton icon={<Icon name="x" size={14} />} aria-label="Убрать вершину" title="Убрать вершину" size="s" onClick={p.onRemove} />}
    </>
  );
}

/** A text area applied on leaving it. */
export function HintArea(p: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(p.value);
  useEffect(() => setDraft(p.value), [p.value]);
  return (
    <Textarea
      size="s"
      rows={2}
      fullWidth
      aria-label="Подсказка"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== p.value) p.onCommit(draft); }}
    />
  );
}

/**
 * The hint of a zone inside a panorama (card 18.4): its coordinates are the panorama's, it works only while the frame
 * shows it, and the positions at which it is seen whole.
 *
 * @param s - The scenario.
 * @param z - The zone.
 * @param host - The element it lies in.
 * @returns The hint.
 */
function inScrollDesc(s: Scenario, z: Zone, host: NonNullable<Scene["elements"]>[number]): string {
  const pano = isScrolling(host) ? panoramaOf(host, new Map(s.media.map((m) => [m.id, m]))) : null;
  if (!pano || !isScrolling(host)) return `Зона внутри прокрутки «${host.id}»: координаты — в панораме`;
  const whole = wholeRange(z, host, maxScroll(host, pano));
  return `Зона внутри прокрутки «${host.id}»: координаты — в панораме ${pano.w} × ${pano.h}, зона прокручивается с ней и задействуется, только когда видна в рамке. `
    + (whole ? `Целиком видна при положении ${whole[0]}–${whole[1]} px` : "Целиком в рамку не помещается");
}

/**
 * The properties of a zone.
 *
 * @param p - The zone and where it is.
 * @returns The sections.
 */
export function ZonePanel(p: ZonePanelProps) {
  const { scenario, variant, scene, zone: z, apply } = p;
  const d = variant.id;
  const sc = scene.id;
  const elements = (scene.elements ?? []).filter((e) => !isSceneShot(scene, e.id));
  const shape = z.shape ?? "rect";
  const host = z.in !== undefined ? scene.elements?.find((e) => e.id === z.in) : undefined;
  const milestones = zoneMilestones(variant, sc, z.id);
  const events = zoneEvents(scenario, scene, z.id);
  const box = frameOf(scenario, scene, { kind: "zone", id: z.id });
  const geometry = isPolygon(z)
    ? <VertexRows points={z.points} vertex={p.vertex} onPoints={(pts, label) => apply(label, (s) => setZonePoints(s, d, sc, z.id, pts))} />
    : (
      <>
        {box && <FrameFields box={box} onCommit={(b: Box) => apply("Изменить место и размер", (s) => setFrame(s, d, sc, { kind: "zone", id: z.id }, b))} />}
        {shape === "rect" && (
          <FormField label="Скругление углов">
            <NumberField value={z.shape !== "ellipse" ? z.radius ?? 0 : 0} label="Скругление" width={120} onCommit={(r) => apply("Изменить скругление", (s) => setZoneRadius(s, d, sc, z.id, r))} />
          </FormField>
        )}
      </>
    );

  const basics = (
    <div className="ou-formgroup ou-formgroup--one">
      <FormField label="Название">
        <CommitInput value={z.title ?? z.id} label="Название" onCommit={(t) => { apply("Переименовать зону", (s) => setZoneProps(s, d, sc, z.id, { title: t })); }} />
      </FormField>
      <FormField
        label={host ? "Лежит в элементе" : "Принадлежит элементу"}
        hint={host ? inScrollDesc(scenario, z, host) : z.element ? boundZoneDesc(z.element) : OWN_ZONE_DESC}
      >
        <Select
          size="s"
          fullWidth
          aria-label={host ? "Лежит в элементе" : "Принадлежит элементу"}
          value={z.in ?? z.element ?? ""}
          options={[{ value: "", label: "Сцене" }, ...elements.map((e) => ({ value: e.id, label: e.scroll !== undefined ? `${e.id} · прокрутка` : e.id }))]}
          onChange={(v) => {
            const into = elements.find((e) => e.id === v);
            const label = into?.scroll !== undefined ? "Положить в прокрутку" : host ? "Вынести из прокрутки" : v ? "Привязать к элементу" : "Отвязать от элемента";
            apply(label, (s) => placeZoneIn(s, d, sc, z.id, v || undefined, p.scrollPos));
          }}
        />
      </FormField>
      <FormField label="Форма">
        <SegmentedControl
          size="s"
          iconOnly
          aria-label="Форма"
          value={shape}
          items={SHAPES.map((x) => ({ value: x.value, ariaLabel: x.ariaLabel, icon: <Icon name={x.icon} size={14} /> }))}
          onChange={(v) => apply("Изменить форму", (s) => setZoneShape(s, d, sc, z.id, v))}
        />
      </FormField>
      {geometry}
      <FormField label="Вехи маршрутов">
        {milestones.length ? (
          <div className="ou-stack ou-stack--gap-1">
            <div className="ou-stack ou-stack--gap-1">
              {milestones.map((m) => <Text key={`${m.route}-${m.n}`} variant="body-s">{milestoneText(m)}</Text>)}
            </div>
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
              <Button variant="ghost" size="s" leadingIcon={<Icon name="route" />} disabled title={LATER}>К маршрутам</Button>
            </div>
          </div>
        ) : <Text variant="body-s" tone="muted">{NO_MILESTONES}</Text>}
      </FormField>
      <FormField label="Действие">
        <Select
          size="s"
          fullWidth
          aria-label="Действие"
          value={z.action ?? "click"}
          options={(Object.keys(ACTION_TITLE) as ZoneAction[]).map((a) => ({ value: a, label: ACTION_TITLE[a] }))}
          onChange={(v) => apply("Изменить действие", (s) => setZoneProps(s, d, sc, z.id, { action: v }))}
        />
      </FormField>
      <Switch
        size="s"
        label="Скрыто"
        description={ZONE_HIDDEN_DESC}
        checked={z.hidden === true}
        onChange={(e) => apply("Скрыть или показать", (s) => setHidden(s, d, sc, [{ kind: "zone", id: z.id }], e.target.checked))}
      />
    </div>
  );

  const reactions = (
    <div className="ou-stack ou-stack--gap-1">
      {events.length
        ? events.map((e) => (
          <LinkRow
            key={e.title}
            icon="zap"
            text={e.title}
            arrowLabel="Открыть во вкладке «Реакции»"
            onGo={p.onOpenEvent && (() => p.onOpenEvent?.(eventSelection(d, sc, eventOfSource(e.source))))}
          />
        ))
        : <Text variant="body-s">Реакций нет</Text>}
      {!events.length && (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Button
            variant="ghost"
            size="s"
            leadingIcon={<Icon name="plus" />}
            disabled={!p.onOpenEvent}
            onClick={() => p.onOpenEvent?.(eventSelection(d, sc, { zone: z.id }))}
          >
            Добавить реакцию
          </Button>
        </div>
      )}
    </div>
  );

  const focusMedia = z.focusMedia ? scenario.media.find((m) => m.id === z.focusMedia) : undefined;
  const inherited = actionCost({ ...z, cost: undefined }, scenario.settings?.costs);
  return (
    <Accordion key={z.id} variant="plain" type="multiple" defaultValue={["basics", "reactions", ...(z.hint ? ["hint"] : [])]}>
      <AccordionItem value="basics" title="Основное">{basics}</AccordionItem>
      <AccordionItem value="reactions" title="Реакции">{reactions}</AccordionItem>
      <AccordionItem value="hint" title="Подсказка">
        <HintArea value={z.hint ?? ""} onCommit={(h) => apply("Изменить подсказку", (s) => setZoneProps(s, d, sc, z.id, { hint: h }))} />
      </AccordionItem>
      <AccordionItem value="cost" title="Оценка">
        <PriceField
          label="Цена клика"
          own={z.cost}
          inherited={inherited}
          hint={ZONE_COST_DESC}
          onCommit={(cost) => apply(cost === null ? "Вернуть цену как в сценарии" : "Цена клика", (s) => setZoneProps(s, d, sc, z.id, { cost }))}
          onGoSettings={p.onGoCosts}
        />
      </AccordionItem>
      <AccordionItem value="keyboard" title="Клавиатура">
        <FormField label="Вид в фокусе" hint={FOCUS_LOOK_DESC}>
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
            <Text variant="body-s">{focusMedia ? focusMedia.title : z.focusMedia ?? "как в сценарии"}</Text>
            <span className="ou-grow" />
            {z.focusMedia && (
              <IconButton
                icon={<Icon name="rotate-ccw" size={14} />}
                aria-label="Вернуть как в сценарии"
                title="Вернуть как в сценарии"
                size="xs"
                onClick={() => apply("Вид в фокусе как в сценарии", (s) => setZoneProps(s, d, sc, z.id, { focusMedia: "" }))}
              />
            )}
            <Button variant="ghost" size="s" leadingIcon={<Icon name="image" />} disabled={!p.onPickFocus} onClick={p.onPickFocus}>
              Своё изображение
            </Button>
          </div>
        </FormField>
      </AccordionItem>
    </Accordion>
  );
}

/** Props of {@link ElementPanel}. */
export interface ElementPanelProps {
  scenario: Scenario;
  variant: Variant;
  scene: Scene;
  element: string;
  apply: ApplyEdit;
  /** Goes to the source of a reaction; zones only in this stage. */
  onSelect: (sel: Selection) => void;
  /** «Заменить»: opens the menu «Из файла…», «Из галереи…», «Из буфера обмена» under the button. */
  onReplace: (at: { x: number; y: number }) => void;
  /** «Вырезать фрагмент» of the element's image (card 12.14). */
  onFragment?: () => void;
  /** «Собрать панораму…» (card 18.6); absent — the button stands unavailable. */
  onStitch?: () => void;
}

/** The hint of «Прокрутка» (card 18.2). */
const SCROLL_DESC = "Изображение прокручивается внутри рамки по одной оси. В прогоне прокрутка — действие участника: колесо, полоса и клавиши до паузы 0,5 с — одна серия";
/** The hint of the frame of a scrolling element (card 18.2). */
const SCROLL_FRAME_DESC = "Видимая часть панорамы на сцене. Маркеры рамки на холсте меняют её, не трогая панораму";
/** The hint of «Положение при первом показе» (card 18.2). */
const START_DESC = "Сколько панорамы прокручено, когда элемент впервые появляется в прогоне. Дальше положение помнится до конца прогона, как видимость, и на соседних сценах с тем же элементом";
/** The hint of «Плитки» (card 18.2). */
const TILES_DESC = "Панорама хранится частями не длиннее 3840 px — лимит изображения. Плитки лежат в галерее, плеер подгружает их по мере прокрутки";
/** The hint of the zones inside (card 18.2). */
const INSIDE_DESC = "Координаты зон — в панораме. Зона задействуется, только когда видна в рамке";
/**
 * The warning of a panorama not longer than its frame (card 18.3).
 *
 * @param w - The width of the panorama.
 * @param h - Its height.
 * @returns The words.
 */
export const shortPanorama = (w: number, h: number) =>
  `Изображение ${w} × ${h} не длиннее рамки — прокручивать нечего. Уменьшите рамку маркерами на холсте или замените изображение панорамой`;

/**
 * The name of a panorama: the title of its first tile without « · 1».
 *
 * @param title - The title of the first tile.
 * @returns The name.
 */
export const panoramaName = (title: string): string => imageName(title).replace(/\s·\s\d+$/, "");

/**
 * The name of an image without its extension.
 *
 * @param title - The title or the file.
 * @returns The name.
 */
export const imageName = (title: string): string => title.replace(/^.*\//, "").replace(/\.[^.]+$/, "");

/**
 * The properties of an element.
 *
 * @param p - The element and where it is.
 * @returns The fields.
 */
export function ElementPanel(p: ElementPanelProps) {
  const { scenario, variant, scene, element, apply } = p;
  const [unscroll, setUnscroll] = useState(false);
  const d = variant.id;
  const sc = scene.id;
  const el = scene.elements?.find((e) => e.id === element);
  if (!el) return null;
  const box = frameOf(scenario, scene, { kind: "element", id: element });
  const lines = affectsOf(scenario, scene, element);
  const go = (src: ReactionSource) => () => p.onSelect(sourceSelection(d, sc, eventOfSource(src)));
  const shot = isSceneShot(scene, element);
  const lib = new Map(scenario.media.map((m) => [m.id, m]));
  const pano = isScrolling(el) ? panoramaOf(el, lib) : null;
  const max = pano && isScrolling(el) ? maxScroll(el, pano) : 0;
  const inside = zonesIn(scene, element);
  // Nothing to scroll (card 18.3): the element is shown as a plain one, its only tile as its image, with the warning.
  const short = isShortScroll(el, lib);
  const media = el.media !== undefined ? lib.get(el.media) : short ? lib.get(el.tiles![0]) : undefined;
  const setAxis = (v: ScrollAxis | "none") => {
    if (v === "none" && inside.length) { setUnscroll(true); return; }
    apply(v === "none" ? "Убрать прокрутку" : "Прокрутка элемента", (s) => setScrollAxis(s, d, sc, element, v === "none" ? null : v));
  };
  const scrollField = !shot && (
    <FormField
      label="Прокрутка"
      hint={el.scroll !== undefined && pano && max === 0 ? shortPanorama(pano.w, pano.h) : SCROLL_DESC}
      tone={el.scroll !== undefined && pano && max === 0 ? "warning" : undefined}
    >
      <SegmentedControl<ScrollAxis | "none">
        size="s"
        stretch
        aria-label="Прокрутка"
        value={el.scroll ?? "none"}
        items={SCROLL_AXIS_LABELS.map(([value, label]) => ({
          value,
          label,
          disabled: el.scroll !== undefined && value !== "none" && value !== el.scroll && !axisChangeable(el),
          ariaLabel: el.scroll !== undefined && value !== "none" && value !== el.scroll && !axisChangeable(el) ? `${label}: ${AXIS_LOCKED_TIP}` : undefined,
        }))}
        onChange={setAxis}
      />
    </FormField>
  );
  const confirm = unscroll && (
    <ModalDialog
      open
      onClose={() => setUnscroll(false)}
      size="s"
      icon={<Icon name="triangle-alert" size={20} />}
      iconTone="warning"
      title="Убрать прокрутку?"
      description={`${UNSCROLL_QUESTION.replace(/^Убрать прокрутку\? /, "")}: ${inside.length}`}
      footer={(
        <>
          <Button variant="secondary" onClick={() => setUnscroll(false)}>Отмена</Button>
          <Button variant="primary" autoFocus onClick={() => { setUnscroll(false); apply("Убрать прокрутку", (s) => setScrollAxis(s, d, sc, element, null)); }}>Убрать прокрутку</Button>
        </>
      )}
    />
  );
  if (el.scroll !== undefined && !short) {
    const first = el.tiles?.[0] !== undefined ? lib.get(el.tiles[0]) : undefined;
    const axisLetter = el.scroll === "y" ? "Y" : "X";
    return (
      <>
        <FormField label="Изображение">
          <div className="ou-stack ou-stack--gap-2">
            <FileItem
              name={panoramaName(first?.title ?? first?.file ?? el.id)}
              meta={pano ? `панорама ${pano.w} × ${pano.h} · плиток ${pano.tiles.length}` : "панорама не собрана: плитки нет в галерее"}
              kind="img"
              thumb={first ? <img className="tb-simed-thumb" src={first.file} alt="" /> : undefined}
            />
            {/* One under the other (card 18.2): in Roboto the two do not fit the width of the panel. */}
            <div className="ou-stack ou-stack--gap-1 ou-stack--ai-start">
              <Button
                variant="secondary"
                size="s"
                leadingIcon={<Icon name="replace" />}
                aria-haspopup="menu"
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); p.onReplace({ x: r.left, y: r.bottom + 4 }); }}
              >
                Заменить панораму
              </Button>
              <Button variant="ghost" size="s" leadingIcon={<Icon name="images" />} disabled={!p.onStitch} title={p.onStitch ? undefined : LATER} onClick={() => p.onStitch?.()}>Собрать панораму…</Button>
            </div>
          </div>
        </FormField>
        {scrollField}
        {box && (
          <FormField label="Рамка — окно прокрутки" hint={SCROLL_FRAME_DESC}>
            <FrameFields box={box} onCommit={(b) => apply("Изменить рамку", (s) => setFrame(s, d, sc, { kind: "element", id: element }, b))} />
          </FormField>
        )}
        <FormField label="Положение при первом показе" hint={START_DESC}>
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
            <NumberField value={el.start ?? 0} label="Положение при первом показе" prefix={axisLetter} width={120} onCommit={(v) => apply("Положение при первом показе", (s) => setScrollStart(s, d, sc, element, Math.min(v, max)))} />
            <Text variant="body-s" tone="muted">{(el.start ?? 0) === 0 ? "px панорамы · в начале" : `px панорамы из ${max}`}</Text>
          </div>
        </FormField>
        <FormField label="Плитки" hint={TILES_DESC}>
          <div className="ou-stack ou-stack--gap-1">
            {(el.tiles ?? []).map((id, i) => {
              const m = lib.get(id);
              return (
                <FileItem
                  key={`${id}:${i}`}
                  name={m?.title ?? id}
                  meta={m ? `плитка ${i + 1} из ${el.tiles!.length} · ${m.w} × ${m.h}` : "нет в галерее"}
                  kind="img"
                  thumb={m ? <img className="tb-simed-thumb" src={m.file} alt="" /> : undefined}
                />
              );
            })}
          </div>
        </FormField>
        <FormField label={`Зоны внутри прокрутки: ${inside.length}`} hint={INSIDE_DESC}>
          <div className="ou-stack ou-stack--gap-1">
            {inside.length
              ? inside.map((z) => (
                <LinkRow
                  key={z.id}
                  icon="mouse-pointer-click"
                  text={`${z.title ?? z.id} · ${el.scroll === "y" ? "y" : "x"} ${el.scroll === "y" ? frameOf(scenario, scene, { kind: "zone", id: z.id })?.y : frameOf(scenario, scene, { kind: "zone", id: z.id })?.x}`}
                  arrowLabel="Выделить зону"
                  onGo={() => p.onSelect({ kind: "zone", device: d, scene: sc, zone: z.id })}
                />
              ))
              : <Text variant="body-s" tone="muted">Зон нет. Прокрутите рамку колесом на холсте и нарисуйте зону внутри</Text>}
          </div>
        </FormField>
        <Switch
          size="s"
          label="Скрыто"
          description={ELEMENT_HIDDEN_DESC}
          checked={el.hidden === true}
          onChange={(e) => apply("Скрыть или показать", (s) => setHidden(s, d, sc, [{ kind: "element", id: element }], e.target.checked))}
        />
        <Switch
          size="s"
          label="Тень"
          description={SHADOW_DESC}
          checked={el.shadow === true}
          onChange={(e) => apply("Тень элемента", (s) => setShadow(s, d, sc, element, e.target.checked))}
        />
        {confirm}
      </>
    );
  }
  return (
    <>
      <FormField label="Изображение">
        <div className="ou-stack ou-stack--gap-2">
          <FileItem
            name={imageName(media?.title ?? media?.file ?? el.media ?? el.id)}
            meta={media ? `${media.w} × ${media.h}` : undefined}
            kind="img"
            thumb={media ? <img className="tb-simed-thumb" src={media.file} alt="" /> : undefined}
          />
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--wrap">
            <Button
              variant="secondary"
              size="s"
              leadingIcon={<Icon name="replace" />}
              aria-haspopup="menu"
              onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); p.onReplace({ x: r.left, y: r.bottom + 4 }); }}
            >
              Заменить
            </Button>
            <Button variant="ghost" size="s" leadingIcon={<Icon name="crop" />} disabled={!media || !p.onFragment} onClick={() => p.onFragment?.()}>Вырезать фрагмент</Button>
            {!shot && <Button variant="ghost" size="s" leadingIcon={<Icon name="images" />} disabled={!p.onStitch} title={p.onStitch ? undefined : LATER} onClick={() => p.onStitch?.()}>Собрать панораму…</Button>}
          </div>
        </div>
      </FormField>
      {scrollField}
      {box && (
        <FormField label="Место и размер">
          <FrameFields box={box} onCommit={(b) => apply("Изменить место и размер", (s) => setFrame(s, d, sc, { kind: "element", id: element }, b))} />
        </FormField>
      )}
      <Switch
        size="s"
        label="Скрыто"
        description={ELEMENT_HIDDEN_DESC}
        checked={el.hidden === true}
        onChange={(e) => apply("Скрыть или показать", (s) => setHidden(s, d, sc, [{ kind: "element", id: element }], e.target.checked))}
      />
      <Switch
        size="s"
        label="Тень"
        description={SHADOW_DESC}
        checked={el.shadow === true}
        onChange={(e) => apply("Тень элемента", (s) => setShadow(s, d, sc, element, e.target.checked))}
      />
      <h3 className="ou-text ou-text--heading-s">Что на него влияет</h3>
      {lines.length ? (
        <div className="ou-stack ou-stack--gap-3">
          {lines.map((l, i) => (
            <div key={i} className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
              <div className="ou-stack ou-stack--gap-0" style={{ flex: 1, minWidth: 0 }}>
                <Text variant="body-s" weight="semibold">{l.what}</Text>
                <Text variant="body-s">{l.from}</Text>
              </div>
              <IconButton
                icon={<Icon name="arrow-right" size={14} />}
                aria-label="Перейти к источнику"
                title={go(l.source) ? "Перейти к источнику" : LATER}
                size="xs"
                disabled={!go(l.source)}
                onClick={go(l.source)}
              />
            </div>
          ))}
        </div>
      ) : <Text variant="body-s">{NO_AFFECTS}</Text>}
    </>
  );
}
