/**
 * @module features/sim-editor/inspector/field-place-panel
 * @description The place of a field on a scene in the inspector (plan Э4, task 3; cards 5.4–5.8; decisions 100,
 * Э4-7). What belongs to the place: «Поле», the frame, «Редактируется пользователем», «Скрыто», for a choice «Вид на
 * сцене»; the frames of a check box or of every option with «Выровнять отметку по зоне нажатия»; for a list the image
 * of the open list and its rows with «Вырезать фрагмент» (card 12.14); «Отметка» of a check box and of options — the
 * images of the checked and unchecked mark or the player's icon (card 5.5, plan Э9, decision Э9-9); «Реакции»; «Что на него влияет». The last section, «Поле „…“», is what every scene
 * placing the field shares (decision 100): the initial value and the mask are edited there with a note that the edit
 * reaches every scene; the rest is read-only, with «Изменить в описании поля».
 *
 * The look of the place (plan Э4, task 7; cards 8.10 – 8.12): «Текст в поле» of a text field and of a list, «Рамка и
 * фон» of a text field — the scenario's values «как в сценарии», the place's own with «Вернуть как в сценарии»
 * (`look-panel`). The panel of a frame just drawn waits for its field (card 5.8, «Новое место поля»).
 */
import { Accordion, AccordionItem, Button, ColorPicker, FormField, IconButton, Input, SegmentedControl, Select, Switch, Text } from "@skillum/ui-kit";
import { useState } from "react";
import type { Box, FieldDef, FieldPlacement, Scenario, Scene, Variant } from "@shared/sim/contract";
import type { AnswerRuleSet } from "@shared/answer-check/rules";
import { describeNumericRule } from "@shared/answer-check/describe";
import { applyMask } from "@shared/sim/mask";
import { DEFAULT_TEXT } from "@shared/sim/field-look";
import {
  alignMark, distributeRows, isFieldOnScene, setChoiceView, setFieldPlaceProps, setFieldProps, setPlaceField,
} from "../document/fields";
import { setFrame, setHidden } from "../document/objects";
import { placeFrame, placeHasOwnFrame, type MarkAlign } from "../document/place-geometry";
import type { Selection } from "../document/selection";
import { setMarkImage, type FragmentTarget, type MarkState } from "../fragment/target";
import { eventOfSource, eventSelection, sourceSelection } from "../reactions/reactions-model";
import { Icon } from "../window/icons";
import { NO_AFFECTS, affectsOf, sceneEvents } from "./facts";
import type { FieldApply } from "./field-def-panel";
import { CommitInput, FrameFields } from "./fields";
import type { Pipette } from "./look-fields";
import { PlaceFrameFields, PlaceTextFields } from "./look-panel";

/** The hint of «Скрыто» of a field place (decision 75). */
export const PLACE_HIDDEN_DESC = "Скрытое место не видно участнику и не принимает ввод, пока его не покажет реакция";
/** The note of what the section of the field changes (decision 100). */
export const SHARED_NOTE = "Меняет поле на всех сценах, где оно стоит";
/** The caption of a frame waiting for its field (card 5.8). */
export const NEW_PLACE_NOTE = "Выберите поле в списке у рамки или в этом списке: остальные свойства места откроются после выбора";
/** The tip of a link to a part of the editor not built yet (decision Э2-9). */
const LATER = "Появится на следующих этапах редактора";

/** The six buttons of «Выровнять отметку по зоне нажатия», in the order of the wireframe. */
const ALIGN: { how: MarkAlign; icon: string; label: string }[] = [
  { how: "left", icon: "align-start-vertical", label: "По левому краю" },
  { how: "hcenter", icon: "align-center-vertical", label: "По центру" },
  { how: "right", icon: "align-end-vertical", label: "По правому краю" },
  { how: "top", icon: "align-start-horizontal", label: "По верхнему краю" },
  { how: "vcenter", icon: "align-center-horizontal", label: "По середине" },
  { how: "bottom", icon: "align-end-horizontal", label: "По нижнему краю" },
];

/**
 * A frame as the reference line of the inspector: «Отметка: 422, 800 · 28 × 28».
 *
 * @param what - What the frame is.
 * @param r - The frame.
 * @returns The line.
 */
export const frameLine = (what: string, r: readonly number[]) => `${what}: ${r[0]}, ${r[1]} · ${r[2]} × ${r[3]}`;

/**
 * The correct value of a field in one line, as the section of the field shows it read-only.
 *
 * @param f - The field.
 * @returns The text.
 */
export function correctText(f: FieldDef): string {
  if (f.correct === undefined) return "не задано";
  if (f.kind === "check") return f.correct === true ? "да" : "нет";
  if (f.kind === "choice") return f.options?.find((o) => o.value === f.correct)?.label ?? String(f.correct);
  const set = f.correct as AnswerRuleSet;
  const words = (set.rules ?? []).map((r) => (r.kind === "number" ? describeNumericRule(r, set.unit ?? "") : r.match === "regex" ? r.value : `«${r.value}»`));
  return words.length ? words.join(set.join === "all" ? " и " : " или ") : "не задано";
}

/**
 * How many scenes place a field.
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @returns The count.
 */
export function scenesOf(s: Scenario, field: string): number {
  return s.variants.reduce((n, v) => n + v.scenes.filter((x) => (x.fields ?? []).some((p) => p.field === field)).length, 0);
}

/** A read-only fact of the section of the field. */
function Fact(p: { what: string; value: string }) {
  return (
    <div className="ou-stack ou-stack--gap-0">
      <Text variant="body-s" weight="semibold">{p.what}</Text>
      <Text variant="body-s">{p.value}</Text>
    </div>
  );
}

/** The mask and its probe of the section of the field. */
function MaskProbe(p: { field: FieldDef; apply: FieldApply }) {
  const mask = p.field.mask ?? "";
  const [probe, setProbe] = useState("");
  return (
    <>
      <FormField label="Маска ввода">
        <CommitInput value={mask} label="Маска ввода" onCommit={(v) => p.apply("Изменить маску", (s) => setFieldProps(s, p.field.id, { mask: v.trim() || undefined }))} />
      </FormField>
      <FormField label="Проба" hint={SHARED_NOTE}>
        <Input size="m" fullWidth aria-label="Проба маски" value={probe} disabled={!mask} onChange={(e) => setProbe(mask ? applyMask(mask, e.target.value) : e.target.value)} />
      </FormField>
    </>
  );
}

/**
 * «Текст в пустом поле» of a field (decision 144): shared by every scene, as the mask, edited in the description of the
 * field and in «Поле „…“» of a place.
 *
 * @param p - The field, what edits it and the hint under the input.
 * @returns The field.
 */
export function PlaceholderField(p: { field: FieldDef; apply: FieldApply; hint?: string }) {
  return (
    <FormField label="Текст в пустом поле" hint={p.hint}>
      <CommitInput
        value={p.field.placeholder ?? ""}
        label="Текст в пустом поле"
        placeholder="нет"
        onCommit={(v) => p.apply("Изменить текст в пустом поле", (s) => setFieldProps(s, p.field.id, { placeholder: v.trim().slice(0, 100) || undefined }))}
      />
    </FormField>
  );
}

/**
 * «Поле „…“» of a place (decision 100): what every scene placing the field shares.
 *
 * @param p - The field and what edits it.
 * @returns The section body.
 */
function SharedSection(p: { scenario: Scenario; field: FieldDef; apply: FieldApply; onOpen: () => void }) {
  const { field: f, apply } = p;
  const set = (label: string, patch: Parameters<typeof setFieldProps>[2]) => apply(label, (s) => setFieldProps(s, f.id, patch));
  const options = f.options ?? [];
  let edit: React.ReactNode;
  if (f.kind === "choice") {
    edit = (
      <FormField label="Начальное значение" hint={SHARED_NOTE}>
        <Select
          size="s"
          fullWidth
          aria-label="Начальное значение"
          value={typeof f.initial === "string" ? f.initial : ""}
          options={[{ value: "", label: "не выбрано" }, ...options.map((o) => ({ value: o.value, label: o.label }))]}
          onChange={(v) => set("Изменить начальное значение", { initial: v || undefined })}
        />
      </FormField>
    );
  } else if (f.kind === "check") {
    edit = (
      <FormField label="Начальное значение" hint={SHARED_NOTE}>
        <SegmentedControl
          size="s"
          aria-label="Начальное значение"
          value={f.initial === true ? "yes" : "no"}
          items={[{ value: "yes", label: "да" }, { value: "no", label: "нет" }]}
          onChange={(v) => set("Изменить начальное значение", { initial: v === "yes" ? true : undefined })}
        />
      </FormField>
    );
  } else {
    edit = (
      <>
        <FormField label="Начальное значение">
          <CommitInput
            value={typeof f.initial === "string" ? f.initial : ""}
            label="Начальное значение"
            placeholder="пусто"
            onCommit={(v) => set("Изменить начальное значение", { initial: v === "" ? undefined : v })}
          />
        </FormField>
        <MaskProbe field={f} apply={apply} />
      </>
    );
  }
  const fault = f.correct === undefined ? "недоступен: нет верного значения" : f.inputFault ? "включён" : "выключен";
  return (
    <div className="ou-formgroup ou-formgroup--one">
      {f.kind !== "check" && <PlaceholderField field={f} apply={apply} />}
      {edit}
      <div className="ou-stack ou-stack--gap-3">
        <Fact what="Верное значение" value={correctText(f)} />
        <Fact what="Неверный ввод — сбой" value={fault} />
        {f.kind === "text" && <Fact what="Вставка" value={f.allowPaste ? "разрешена" : "запрещена"} />}
        <Fact what="Подсказка" value={f.hint?.trim() || "нет"} />
      </div>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Button variant="ghost" size="s" leadingIcon={<Icon name="arrow-right" />} onClick={p.onOpen}>Изменить в описании поля</Button>
      </div>
    </div>
  );
}

/** Props of {@link FieldPlacePanel}. */
export interface FieldPlacePanelProps {
  scenario: Scenario;
  variant: Variant;
  scene: Scene;
  place: FieldPlacement;
  /** The current option of a choice (card 5.5); `null` — the first. */
  option: string | null;
  onOption: (option: string) => void;
  apply: FieldApply;
  /** Goes to another object: the field of the scenario, the source of a reaction. */
  onSelect: (sel: Selection) => void;
  /** «Выбрать» the image of the open list (card 5.7). */
  onPickListImage: () => void;
  /** «Вырезать фрагмент» of the list image or of a mark image (cards 12.14, 12.15). */
  onFragment?: (t: FragmentTarget) => void;
  /** «Выбрать» an image of a mark state from the gallery (card 5.5). */
  onPickMark?: (state: MarkState) => void;
  /** «Добавить реакцию» and the arrow of the event: the event in the «Реакции» tab (card 6.7). */
  onOpenEvent?: (sel: Selection) => void;
  /** The pipette of the window, for the colours of «Текст в поле» and «Рамка и фон» (card 8.8). */
  pipette?: Pipette;
  /** «Взять вид со скриншота» of «Рамка и фон» (decision 144, cards 5.13, 5.14). */
  onSampleLook?: () => void;
  /** «Подогнать отметки по скриншоту» of «Варианты на сцене» and «Рамки» (decision 145, card 5.16). */
  onFitMarks?: () => void;
}

/**
 * The properties of a field place.
 *
 * @param p - The place and what edits it.
 * @returns The sections.
 */
export function FieldPlacePanel(p: FieldPlacePanelProps) {
  const { scenario: s, variant, scene, place, apply } = p;
  const d = variant.id;
  const sc = scene.id;
  const f = s.fields?.find((x) => x.id === place.field);
  if (!f) return null;
  const fieldOptions = (s.fields ?? []).map((x) => ({
    value: x.id,
    label: x.title ?? x.id,
    disabled: x.id !== f.id && isFieldOnScene(s, d, sc, x.id),
  }));
  const choice = f.kind === "choice";
  const list = choice && place.view === "list";
  const ownFrame = placeHasOwnFrame(place);
  const box = placeFrame(place);
  const basics = (
    <div className="ou-formgroup ou-formgroup--one">
      <FormField label="Поле">
        <Select
          size="s"
          fullWidth
          aria-label="Поле"
          value={f.id}
          options={fieldOptions}
          onChange={(v) => apply("Изменить поле места", (x) => setPlaceField(x, d, sc, f.id, v), undefined)}
        />
      </FormField>
      {ownFrame && box && !list && (
        <FormField label="Место и размер">
          <FrameFields box={box} onCommit={(b: Box) => apply("Изменить место и размер", (x) => setFrame(x, d, sc, { kind: "field", id: f.id }, b))} />
        </FormField>
      )}
      <Switch
        size="s"
        label="Редактируется пользователем"
        checked={place.editable !== false}
        onChange={(e) => apply("Изменить «Редактируется пользователем»", (x) => setFieldPlaceProps(x, d, sc, f.id, { editable: e.target.checked ? undefined : false }))}
      />
      <Switch
        size="s"
        label="Скрыто"
        description={PLACE_HIDDEN_DESC}
        checked={place.hidden === true}
        onChange={(e) => apply("Скрыть или показать", (x) => setHidden(x, d, sc, [{ kind: "field", id: f.id }], e.target.checked))}
      />
      {choice && (
        <FormField label="Вид на сцене">
          <SegmentedControl
            size="s"
            stretch
            aria-label="Вид на сцене"
            value={list ? "list" : "options"}
            items={[{ value: "options", label: "Варианты" }, { value: "list", label: "Список" }]}
            onChange={(v) => apply("Изменить вид на сцене", (x) => setChoiceView(x, d, sc, f.id, v))}
          />
        </FormField>
      )}
    </div>
  );

  const events = sceneEvents(s, scene).filter((e) => e.source.kind === "field" && e.source.field === f.id);
  const reactions = (
    <div className="ou-stack ou-stack--gap-1">
      {events.length
        ? events.map((e) => (
          <div key={e.title} className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
            <Icon name="zap" size={14} />
            <Text variant="body-s">{e.title}</Text>
            <span className="ou-grow" />
            <IconButton
              icon={<Icon name="arrow-right" size={14} />}
              aria-label="Открыть во вкладке «Реакции»"
              title="Открыть во вкладке «Реакции»"
              size="xs"
              disabled={!p.onOpenEvent}
              onClick={() => p.onOpenEvent?.(eventSelection(d, sc, { field: f.id }))}
            />
          </div>
        ))
        : <Text variant="body-s">Реакций нет</Text>}
      {!events.length && (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Button
            variant="ghost"
            size="s"
            leadingIcon={<Icon name="plus" />}
            disabled={!p.onOpenEvent}
            onClick={() => p.onOpenEvent?.(eventSelection(d, sc, { field: f.id }))}
          >
            Добавить реакцию
          </Button>
        </div>
      )}
    </div>
  );

  const lines = affectsOf(s, scene, `field:${f.id}`);
  const affects = lines.length ? (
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
            title="Перейти к источнику"
            size="xs"
            onClick={() => p.onSelect(sourceSelection(d, sc, eventOfSource(l.source)))}
          />
        </div>
      ))}
    </div>
  ) : <Text variant="body-s">{NO_AFFECTS}</Text>;

  const shared = (
    <SharedSection scenario={s} field={f} apply={apply} onOpen={() => p.onSelect({ kind: "field", field: f.id })} />
  );
  const sharedTitle = `Поле «${f.title ?? f.id}»`;
  const sharedSub = `Общее для всех сцен: ${scenesOf(s, f.id)}`;

  const pipette: Pipette = p.pipette ?? { key: null, toggle: () => {} };
  const lookProps = { scenario: s, device: d, scene: sc, place, apply, pipette, list, empty: f.kind === "text" || list, onSample: p.onSampleLook };
  const textItem = <AccordionItem key="text" value="text" title="Текст в поле"><PlaceTextFields {...lookProps} /></AccordionItem>;

  if (!choice && f.kind !== "check") {
    return (
      <Accordion key={`${sc}/${f.id}`} variant="plain" type="multiple" defaultValue={["basics", "reactions", "affects", "shared"]}>
        <AccordionItem value="basics" title="Основное">{basics}</AccordionItem>
        <AccordionItem value="reactions" title="Реакции">{reactions}</AccordionItem>
        {textItem}
        <AccordionItem value="frame" title="Рамка и фон"><PlaceFrameFields {...lookProps} /></AccordionItem>
        <AccordionItem value="affects" title="Что на него влияет">{affects}</AccordionItem>
        <AccordionItem value="shared" title={sharedTitle} subtitle={sharedSub}>{shared}</AccordionItem>
      </Accordion>
    );
  }

  const labelOf = (v: string) => f.options?.find((o) => o.value === v)?.label ?? v;
  const tail = [
    <AccordionItem key="reactions" value="reactions" title="Реакции">{reactions}</AccordionItem>,
    <AccordionItem key="affects" value="affects" title="Что на него влияет">{affects}</AccordionItem>,
    <AccordionItem key="shared" value="shared" title={sharedTitle} subtitle={sharedSub}>{shared}</AccordionItem>,
  ];

  if (list) {
    const rows = place.list?.rows ?? [];
    const cur = rows.find((r) => r.value === p.option)?.value ?? rows[0]?.value;
    const media = place.list ? s.media.find((m) => m.id === place.list!.media) : undefined;
    const closed = (
      <div className="ou-stack ou-stack--gap-1">
        {box && <Text variant="caption" tone="muted">{frameLine("Рамка", [box.x, box.y, box.w, box.h])}</Text>}
      </div>
    );
    const listBody = (
      <div className="ou-formgroup ou-formgroup--one">
        <FormField label="Изображение списка">
          <div className="ou-stack ou-stack--gap-2">
            {media && (
              <div className="ou-file">
                <div className="ou-file__thumb ou-file__thumb--img"><img src={media.file} alt="" /></div>
                <div className="ou-file__main">
                  <div className="ou-file__name">{media.title}</div>
                  <div className="ou-file__meta">{`${media.w} × ${media.h}`}</div>
                </div>
              </div>
            )}
            <div className="ou-stack ou-stack--row ou-stack--wrap ou-stack--ai-center ou-stack--gap-1">
              <Button variant="secondary" size="s" leadingIcon={<Icon name="image" />} onClick={p.onPickListImage}>Выбрать</Button>
              <Button variant="ghost" size="s" leadingIcon={<Icon name="crop" />} disabled={!media || !p.onFragment} onClick={() => p.onFragment?.({ kind: "list", device: d, scene: sc, field: f.id })}>Вырезать фрагмент</Button>
            </div>
          </div>
        </FormField>
        {place.list && <Text variant="caption" tone="muted">{frameLine("Место", [place.list.x, place.list.y, place.list.w ?? media?.w ?? 0, place.list.h ?? media?.h ?? 0])}</Text>}
        {rows.length > 0 && (
          <FormField label="Строки">
            <div className="ou-stack ou-stack--gap-1">
              {rows.map((r) => (
                <div key={r.value} className={`tb-simed-optrow${r.value === cur ? " is-selected" : ""}`} onClick={() => p.onOption(r.value)}>
                  <div className="ou-stack ou-stack--gap-1">
                    <Text variant="body-s" weight={r.value === cur ? "semibold" : undefined}>{labelOf(r.value)}</Text>
                    <Text variant="caption" tone="muted">{frameLine("Строка", [r.x, r.y, r.w, r.h])}</Text>
                  </div>
                </div>
              ))}
            </div>
          </FormField>
        )}
        {place.list && (
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
            <Button variant="ghost" size="s" leadingIcon={<Icon name="align-vertical-space-around" />} onClick={() => apply("Разложить строки", (x) => distributeRows(x, d, sc, f.id))}>
              Разложить строки по высоте списка
            </Button>
          </div>
        )}
      </div>
    );
    return (
      <Accordion key={`${sc}/${f.id}/list`} variant="plain" type="multiple" defaultValue={["basics", "closed", "list"]}>
        <AccordionItem value="basics" title="Основное">{basics}</AccordionItem>
        <AccordionItem value="closed" title="Закрытое поле">{closed}</AccordionItem>
        <AccordionItem value="frame" title="Рамка и фон"><PlaceFrameFields {...lookProps} /></AccordionItem>
        <AccordionItem value="list" title="Раскрытый список">{listBody}</AccordionItem>
        {textItem}
        {tail}
      </Accordion>
    );
  }

  const align = (option: string | undefined) => (
    <FormField label="Выровнять отметку по зоне нажатия">
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        {ALIGN.map((a, i) => (
          <span key={a.how} style={{ display: "contents" }}>
            {i === 3 && <span className="ou-separator ou-separator--vertical" aria-hidden="true" />}
            <IconButton
              icon={<Icon name={a.icon} size={16} />}
              aria-label={a.label}
              title={a.label}
              size="s"
              onClick={() => apply("Выровнять отметку", (x) => alignMark(x, d, sc, f.id, option, a.how))}
            />
          </span>
        ))}
      </div>
    </FormField>
  );
  const opts = place.options ?? [];
  const cur = opts.find((o) => o.value === p.option)?.value ?? opts[0]?.value;
  // Card 5.16: the marks put on the circles or boxes of the screenshot, every option at once.
  const fit = (
    <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
      <Button variant="ghost" size="s" leadingIcon={<Icon name="scan" />} disabled={!p.onFitMarks} onClick={p.onFitMarks}>
        {opts.length ? "Подогнать отметки по скриншоту" : "Подогнать отметку по скриншоту"}
      </Button>
    </div>
  );
  const frames = opts.length ? (
    <div className="ou-stack ou-stack--gap-2">
    <div className="ou-stack ou-stack--gap-1">
      {opts.map((o) => (
        <div key={o.value} className={`tb-simed-optrow${o.value === cur ? " is-selected" : ""}`} onClick={() => p.onOption(o.value)}>
          <div className="ou-stack ou-stack--gap-1">
            <Text variant="body-s" weight={o.value === cur ? "semibold" : undefined}>{labelOf(o.value)}</Text>
            <Text variant="caption" tone="muted">{frameLine("Отметка", o.mark)}</Text>
            <Text variant="caption" tone="muted">{frameLine("Зона нажатия", o.hit)}</Text>
            {o.value === cur && align(o.value)}
          </div>
        </div>
      ))}
    </div>
    {fit}
    </div>
  ) : place.mark && place.hit ? (
    <div className="ou-stack ou-stack--gap-1">
      <Text variant="caption" tone="muted">{frameLine("Отметка", place.mark)}</Text>
      <Text variant="caption" tone="muted">{frameLine("Зона нажатия", place.hit)}</Text>
      {align(undefined)}
      {fit}
    </div>
  ) : (
    box && <FrameFields box={box} onCommit={(b: Box) => apply("Изменить место и размер", (x) => setFrame(x, d, sc, { kind: "field", id: f.id }, b))} />
  );
  return (
    <Accordion key={`${sc}/${f.id}/${f.kind}`} variant="plain" type="multiple" defaultValue={["basics", "frames", "mark"]}>
      <AccordionItem value="basics" title="Основное">{basics}</AccordionItem>
      <AccordionItem value="frames" title={choice ? "Варианты на сцене" : "Рамки"}>{frames}</AccordionItem>
      <AccordionItem value="mark" title="Отметка">
        <MarkLook scenario={s} device={d} scene={sc} place={place} check={!choice} option={cur} apply={apply} onFragment={p.onFragment} onPickMark={p.onPickMark} />
      </AccordionItem>
      {tail}
    </Accordion>
  );
}

/** Props of {@link MarkLook}. */
interface MarkLookProps {
  scenario: Scenario;
  device: string;
  scene: string;
  place: FieldPlacement;
  /** A check box: «Галочка», a rounded frame. */
  check: boolean;
  /** The option selected in the drawer: the frame a mark is cut at. */
  option: string | undefined;
  apply: FieldApply;
  onFragment?: (t: FragmentTarget) => void;
  onPickMark?: (state: MarkState) => void;
}

/**
 * «Отметка» of a check box and of a choice shown as options (card 5.5, plan Э9 decision Э9-9 and question 3): the look
 * of the mark — two images cut from the screenshot, one for every option, or the player's icon. The images are
 * `marks.checked` and `marks.unchecked` of the place; without them the player draws its icon, whose settings wait for
 * a change of the format and stand disabled.
 *
 * @param p - The place and what edits it.
 * @returns The section.
 */
function MarkLook(p: MarkLookProps) {
  const { scenario: s, place } = p;
  const has = !!(place.marks?.checked || place.marks?.unchecked);
  const [wantImage, setWantImage] = useState(false);
  const mode = has || wantImage ? "image" : "icon";
  const slot = (state: MarkState) => {
    const id = place.marks?.[state];
    const m = id ? s.media.find((x) => x.id === id) : undefined;
    const label = state === "checked" ? "Изображение отмеченного" : "Изображение неотмеченного";
    return (
      <FormField key={state} label={label}>
        <div className="ou-stack ou-stack--gap-2">
          {m ? (
            <div className="ou-file">
              <div className="ou-file__thumb ou-file__thumb--img"><img src={m.file} alt="" /></div>
              <div className="ou-file__main">
                <div className="ou-file__name">{m.title}</div>
                <div className="ou-file__meta">{`${m.w} × ${m.h}`}</div>
              </div>
            </div>
          ) : <Text variant="body-s" tone="muted">Не выбрано</Text>}
          <div className="ou-stack ou-stack--row ou-stack--wrap ou-stack--ai-center ou-stack--gap-1">
            <Button variant="secondary" size="s" leadingIcon={<Icon name="image" />} disabled={!p.onPickMark} onClick={() => p.onPickMark?.(state)}>Выбрать</Button>
            <Button
              variant="ghost"
              size="s"
              leadingIcon={<Icon name="crop" />}
              disabled={!p.onFragment}
              onClick={() => p.onFragment?.({ kind: "mark", device: p.device, scene: p.scene, field: place.field, state, ...(p.option ? { option: p.option } : {}) })}
            >
              Вырезать фрагмент
            </Button>
          </div>
        </div>
      </FormField>
    );
  };
  return (
    <div className="ou-formgroup ou-formgroup--one">
      <FormField label="Вид отметки">
        <SegmentedControl
          size="s"
          stretch
          aria-label="Вид отметки"
          value={mode}
          items={[{ value: "image", label: "Изображение" }, { value: "icon", label: "Значок плеера" }]}
          onChange={(v) => {
            if (v === "image") { setWantImage(true); return; }
            setWantImage(false);
            if (has) {
              p.apply("Вид отметки: значок плеера", (x) => {
                const a = setMarkImage(x, p.device, p.scene, place.field, "checked", undefined) ?? x;
                const b = setMarkImage(a, p.device, p.scene, place.field, "unchecked", undefined) ?? a;
                return b === x ? null : b;
              });
            }
          }}
        />
      </FormField>
      {mode === "image" ? (
        <>
          {slot("checked")}
          {slot("unchecked")}
        </>
      ) : (
        <>
          <div className="tb-simed-pair">
            <FormField label="Значок">
              <Select size="s" fullWidth aria-label="Значок" disabled title={LATER} value={p.check ? "check" : "dot"} options={[{ value: "dot", label: "Точка" }, { value: "check", label: "Галочка" }, { value: "fill", label: "Заливка рамки" }]} onChange={() => {}} />
            </FormField>
            <FormField label="Размер, % рамки">
              <Input size="s" fullWidth aria-label="Размер, % рамки" disabled title={LATER} value="" placeholder="—" onChange={() => {}} />
            </FormField>
          </div>
          <div className="tb-simed-pair">
            <FormField label="Цвет">
              <ColorPicker value={place.style?.color ?? DEFAULT_TEXT.color} aria-label="Цвет значка" disabled title={LATER} onChange={() => {}} />
            </FormField>
            <FormField label="Форма рамки">
              <Select size="s" fullWidth aria-label="Форма рамки" disabled title={LATER} value={p.check ? "round" : "circle"} options={[{ value: "circle", label: "Круг" }, { value: "rect", label: "Прямоугольник" }, { value: "round", label: "Скругление" }]} onChange={() => {}} />
            </FormField>
          </div>
        </>
      )}
    </div>
  );
}

/** Props of {@link NewPlacePanel}. */
export interface NewPlacePanelProps {
  scenario: Scenario;
  device: string;
  scene: string;
  frame: Box;
  /** A field picked in «Поле». */
  onPick: (field: string) => void;
  /** «Место и размер» of the frame. */
  onFrame: (frame: Box) => void;
}

/**
 * «Новое место поля» (card 5.8): the frame just drawn, waiting for its field.
 *
 * @param p - The frame and what to do.
 * @returns The section.
 */
export function NewPlacePanel(p: NewPlacePanelProps) {
  const options = (p.scenario.fields ?? []).map((x) => ({
    value: x.id,
    label: x.title ?? x.id,
    disabled: isFieldOnScene(p.scenario, p.device, p.scene, x.id),
  }));
  return (
    <Accordion variant="plain" type="multiple" defaultValue={["basics"]}>
      <AccordionItem value="basics" title="Основное">
        <div className="ou-formgroup ou-formgroup--one">
          <FormField label="Поле">
            <Select size="s" aria-label="Поле" placeholder="Не выбрано" options={options} value={undefined} onChange={p.onPick} />
          </FormField>
          <FormField label="Место и размер">
            <FrameFields box={p.frame} onCommit={p.onFrame} />
          </FormField>
          <Text variant="caption" tone="muted">{NEW_PLACE_NOTE}</Text>
        </div>
      </AccordionItem>
    </Accordion>
  );
}
