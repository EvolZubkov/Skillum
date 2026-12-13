/**
 * @module features/sim-editor/inspector/device-panel
 * @description The properties of a device (card 9.1) and the confirmation of a new preset (card 9.10).
 *
 * The device is a preset of a computer (plan, Р-8: tablets and phones arrive with step Р5 and are not in the list),
 * so the type, the screen and the screenshot size follow the preset and are only shown. «Своё устройство…» is in the
 * list, disabled until a later stage of the editor (decision Э4-20); a device that is already `custom` keeps its
 * screen read-only. The scale limits are percents, «без предела» when emptied; a sample under each shows a fragment
 * of the start scene's screenshot at that scale. The priority is the place in the «Устройства» list. A new preset
 * whose screenshots no longer match is confirmed by the window (decision Э4-19).
 */
import { useEffect } from "react";
import { Button, FormField, ModalDialog, Select, Text } from "@skillum/ui-kit";
import type { Scenario, Size, Variant } from "@shared/sim/contract";
import { boundsOf } from "@shared/sim/geometry";
import { DESKTOP_PRESETS, DEFAULT_SCALE, presetByKey, SCREENSHOT_ELEMENT_ID } from "@shared/sim/presets";
import { setDeviceProps, shotSize, type PresetChange } from "../document/scenario-props";
import { Icon } from "../window/icons";
import { CommitInput } from "./fields";
import type { ApplyEdit } from "./object-panels";

/** The value of «Своё устройство…» in the preset list. */
const CUSTOM = "custom";

/** The hint of what a later stage of the editor brings (decision Э2-9). */
export const LATER_HINT = "Появится на следующих этапах редактора";

/** The type of every Р1 device. */
export const DESKTOP_TYPE = "Компьютер: мышь и клавиатура";

/** The scale limits a field accepts, in percent. */
const SCALE_RANGE = { min: 10, max: 400 } as const;

/** The fragment of the screenshot a sample shows: its top left corner is this far above and left of the object. */
const SAMPLE_MARGIN = 16;

/**
 * «1920 × 1200».
 *
 * @param s - The size.
 * @returns The text.
 */
export const sizeText = (s: Size) => `${s.w} × ${s.h}`;

/**
 * The label of a preset in the list: «Монитор WUXGA · 1920 × 1200».
 *
 * @param key - The preset key.
 * @returns The label, or `undefined` for `custom` and unknown keys.
 */
export function presetLabel(key: string): string | undefined {
  const p = presetByKey(key);
  return p && `${p.title} · ${sizeText(p.screen)}`;
}

/**
 * «Скриншоты 16 сцен сделаны для 1920 × 1200 и перестанут совпадать с экраном…» (card 9.10).
 *
 * @param change - What the new preset does to the screenshots.
 * @returns The description of the confirmation.
 */
export function presetChangeText(change: PresetChange): string {
  const n = change.scenes;
  const word = n % 10 === 1 && n % 100 !== 11 ? "сцены" : "сцен";
  return `Скриншоты ${n} ${word} сделаны для ${sizeText(change.from)} и перестанут совпадать с экраном. Зоны, элементы `
    + "и места полей останутся на месте: замените скриншоты и проверьте разметку. Действие отменяется Ctrl+Z.";
}

/**
 * The scale limit a field holds: a number of percent, or empty for «без предела».
 *
 * @param v - The limit as a fraction; `null` — no limit; `undefined` — the default.
 * @param fallback - The default fraction.
 * @returns The text of the field.
 */
function percentOf(v: number | null | undefined, fallback: number): string {
  const k = v === undefined ? fallback : v;
  return k === null ? "" : String(Math.round(k * 100));
}

/** Props of {@link ScaleSample}. */
interface ScaleSampleProps {
  scenario: Scenario;
  device: Variant;
  /** The scale as a fraction. */
  scale: number;
}

/**
 * A fragment of the start scene's screenshot at a scale (card 9.1): the corner of the first field place or zone of the
 * scene, where text usually is, or the corner of the screenshot.
 *
 * @param p - The device and the scale.
 * @returns The sample, or nothing when the start scene has no screenshot.
 */
function ScaleSample(p: ScaleSampleProps) {
  const scene = p.device.scenes.find((x) => x.id === p.device.start);
  const shot = scene?.elements?.find((e) => e.id === SCREENSHOT_ELEMENT_ID);
  const media = shot && p.scenario.media.find((m) => m.id === shot.media);
  if (!scene || !shot || !media) return null;
  const zone = scene.zones?.[0];
  const at = scene.fields?.[0] ?? (zone && boundsOf(zone));
  const ox = Math.max(0, (at?.x ?? 0) - SAMPLE_MARGIN);
  const oy = Math.max(0, (at?.y ?? 0) - SAMPLE_MARGIN);
  const k = p.scale;
  return (
    <div className="ou-stack ou-stack--gap-1">
      <div className="tb-simed-sample">
        <img src={media.file} alt="" draggable={false} style={{ width: Math.round((shot.w ?? media.w) * k), left: -Math.round(ox * k), top: -Math.round(oy * k) }} />
      </div>
      <Text variant="caption" tone="muted">{`${Math.round(k * 100)} %`}</Text>
    </div>
  );
}

/** Props of {@link DevicePanel}. */
export interface DevicePanelProps {
  scenario: Scenario;
  device: Variant;
  apply: ApplyEdit;
  /** A preset was picked: the window applies it, or asks first (decision Э4-19). */
  onPreset: (key: string) => void;
}

/**
 * The properties of a device (card 9.1).
 *
 * @param p - The device and what applies a change.
 * @returns The fields.
 */
export function DevicePanel(p: DevicePanelProps) {
  const { scenario: s, device: v } = p;
  const custom = presetByKey(v.preset) === undefined;
  const dpr = v.dpr ?? 1;
  const index = s.variants.findIndex((x) => x.id === v.id);
  const min = v.scale?.min === undefined ? DEFAULT_SCALE.min : v.scale.min;
  const max = v.scale?.max === undefined ? DEFAULT_SCALE.max : v.scale.max;
  const presets = [
    ...DESKTOP_PRESETS.map((x) => ({ value: x.key, label: presetLabel(x.key)!, group: "Компьютер" })),
    { value: CUSTOM, label: <span title={LATER_HINT}>Своё устройство…</span>, disabled: !custom, searchText: "Своё устройство" },
  ];
  /**
   * Applies a scale limit typed in percent.
   *
   * @param side - The lower or the upper limit.
   * @param text - The typed text.
   * @returns The message under the field, or `null`.
   */
  const commitScale = (side: "min" | "max", text: string): string | null => {
    const t = text.trim();
    const n = t ? Number(t) : null;
    if (n !== null && (!Number.isInteger(n) || n < SCALE_RANGE.min || n > SCALE_RANGE.max)) {
      return `Целое число от ${SCALE_RANGE.min} до ${SCALE_RANGE.max}`;
    }
    const k = n === null ? null : n / 100;
    const next = { min, max, [side]: k };
    if (next.min !== null && next.max !== null && next.min > next.max) return side === "min" ? "Больше предела «до»" : "Меньше предела «от»";
    p.apply(side === "min" ? "Изменить нижний предел масштаба" : "Изменить верхний предел масштаба", (d) => setDeviceProps(d, v.id, { scale: next }));
    return null;
  };
  return (
    <div className="tb-simed-stack">
      <FormField label="Предустановка">
        <Select
          size="s"
          fullWidth
          aria-label="Предустановка"
          options={custom ? [{ value: CUSTOM, label: "Своё устройство" }] : presets}
          value={custom ? CUSTOM : v.preset}
          disabled={custom}
          portal
          onChange={(key) => { if (key !== v.preset && key !== CUSTOM) p.onPreset(key); }}
        />
      </FormField>
      <div className="tb-simed-pair">
        <FormField label="Тип"><Text variant="body-s">{DESKTOP_TYPE}</Text></FormField>
        <FormField label="Экран"><Text variant="body-s">{`${sizeText(v.screen)} CSS px · DPR ${dpr.toLocaleString("ru-RU")}`}</Text></FormField>
      </div>
      <FormField label="Размер скриншотов, px"><Text variant="body-m">{sizeText(shotSize(v))}</Text></FormField>
      <FormField label="Масштаб в плеере, %">
        <div className="tb-simed-pair">
          <CommitInput value={percentOf(v.scale?.min, DEFAULT_SCALE.min)} label="Масштаб от" prefix="от" placeholder="без предела" onCommit={(t) => commitScale("min", t)} />
          <CommitInput value={percentOf(v.scale?.max, DEFAULT_SCALE.max)} label="Масштаб до" prefix="до" placeholder="без предела" onCommit={(t) => commitScale("max", t)} />
        </div>
      </FormField>
      {(min !== null || max !== null) && (
        <div className="tb-simed-pair">
          {min !== null ? <ScaleSample scenario={s} device={v} scale={min} /> : <span />}
          {max !== null ? <ScaleSample scenario={s} device={v} scale={max} /> : <span />}
        </div>
      )}
      <FormField label="Приоритет">
        <Text variant="body-s">{`${index + 1} из ${s.variants.length} в списке «Устройства»`}</Text>
      </FormField>
      <FormField label="Стартовая сцена">
        <Select
          size="s"
          fullWidth
          aria-label="Стартовая сцена"
          options={v.scenes.map((x) => ({ value: x.id, label: x.title ?? x.id }))}
          value={v.scenes.some((x) => x.id === v.start) ? v.start : undefined}
          placeholder={v.scenes.length ? "Не выбрана" : "Сцен пока нет"}
          disabled={!v.scenes.length}
          portal
          onChange={(start) => start !== v.start && p.apply("Сделать сцену стартовой", (d) => setDeviceProps(d, v.id, { start }))}
        />
      </FormField>
    </div>
  );
}

/** Props of {@link PresetDialog}. */
export interface PresetDialogProps {
  /** The new preset. */
  preset: string;
  change: PresetChange;
  onChange: () => void;
  onClose: () => void;
}

/**
 * «Сменить экран на 1920 × 1080?» (card 9.10, decision Э4-19). Enter changes, Esc cancels.
 *
 * @param p - The new preset, what it does and the answers.
 * @returns The window.
 */
export function PresetDialog(p: PresetDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); p.onClose(); }
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); p.onChange(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [p]);
  const screen = presetByKey(p.preset)?.screen ?? p.change.to;
  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="m"
      icon={<Icon name="monitor" size={20} />}
      iconTone="warning"
      title={`Сменить экран на ${sizeText(screen)}?`}
      description={presetChangeText(p.change)}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="primary" onClick={p.onChange}>Сменить</Button>
        </>
      )}
    />
  );
}
