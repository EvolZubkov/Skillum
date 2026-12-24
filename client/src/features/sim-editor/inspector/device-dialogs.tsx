/**
 * @module features/sim-editor/inspector/device-dialogs
 * @description The windows of several devices (step Р2; cards 9.3, 9.5, 9.7 – 9.9; decision 114): «Устройство «…»
 * добавлено. С чего начать?», «Скопировать в «…» из устройства», «Создать такую же сцену у …?», «Пересчитать
 * координаты?» and «Очистить разметку в копиях?». Each window answers Enter with its main button and Esc with closing.
 */
import { useEffect, useMemo, useState } from "react";
import { Button, Checkbox, FormField, ModalDialog, RadioGroup, Select, Text } from "@skillum/ui-kit";
import type { Scenario, Variant } from "@shared/sim/contract";
import { sameStage, type DeviceCopy, type LayoutCount, type LayoutMode, type StageKey } from "../document/devices";
import { plural } from "../window/save-status";
import { Icon } from "../window/icons";

/** The scene word forms. */
const SCENES: readonly [string, string, string] = ["сцену", "сцены", "сцен"];

/**
 * The width and height of a device's screenshots.
 *
 * @param v - The device.
 * @returns «1366 × 768».
 */
export const shotText = (v: Pick<Variant, "screen" | "dpr">) => `${Math.round(v.screen.w * (v.dpr ?? 1))} × ${Math.round(v.screen.h * (v.dpr ?? 1))}`;

/**
 * Enter and Esc of a window, caught before the editor's own keys.
 *
 * @param ok - The main button.
 * @param close - Closing.
 */
function useDialogKeys(ok: () => void, close: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); e.stopPropagation(); ok(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [ok, close]);
}

/** Props of {@link DeviceStartDialog}. */
export interface DeviceStartDialogProps {
  title: string;
  onEmpty: () => void;
  onCopy: () => void;
}

/**
 * «Устройство «Ноутбук» добавлено. С чего начать?» (card 9.3). Esc and × are «Начать с пустого»: the device is added.
 *
 * @param p - The device and the answers.
 * @returns The window.
 */
export function DeviceStartDialog(p: DeviceStartDialogProps) {
  useDialogKeys(p.onCopy, p.onEmpty);
  return (
    <ModalDialog
      open
      onClose={p.onEmpty}
      closeOnEsc={false}
      size="m"
      icon={<Icon name="monitor-smartphone" size={20} />}
      iconTone="info"
      title={`Устройство «${p.title}» добавлено. С чего начать?`}
      description="В каждом этапе и в «Маршрутах» у него уже есть своя папка, пока пустая. Сцены можно скопировать у другого устройства и поправить разметку или собрать заново из своих скриншотов."
      footer={(
        <>
          <Button variant="secondary" onClick={p.onEmpty}>Начать с пустого</Button>
          <Button variant="primary" onClick={p.onCopy}>Скопировать из устройства…</Button>
        </>
      )}
    />
  );
}

/** Props of {@link DeviceCopyDialog}. */
export interface DeviceCopyDialogProps {
  scenario: Scenario;
  /** The receiving device. */
  to: string;
  /** Only this stage is offered checked: the window was opened from a device folder of a stage. */
  stage?: string;
  onCopy: (plan: DeviceCopy) => void;
  onClose: () => void;
}

/**
 * «Скопировать в «Ноутбук» из устройства» (card 9.5): the source, its stages and routes on the left; the markup on a
 * screen of another size and the scenes the receiver already holds on the right.
 *
 * @param p - The scenario, the receiver and the answers.
 * @returns The window.
 */
export function DeviceCopyDialog(p: DeviceCopyDialogProps) {
  const s = p.scenario;
  const to = s.variants.find((v) => v.id === p.to)!;
  const sources = s.variants.filter((v) => v.id !== p.to && v.scenes.length > 0);
  const [from, setFrom] = useState(sources[0]?.id ?? "");
  const src = sources.find((v) => v.id === from);
  const stageKeys: StageKey[] = useMemo(() => ((s.stages ?? []).length ? (s.stages ?? []).map((st) => st.id) : [null]), [s.stages]);
  const [stages, setStages] = useState<StageKey[]>(p.stage !== undefined ? [p.stage] : stageKeys);
  const [routes, setRoutes] = useState(true);
  const [layout, setLayout] = useState<LayoutMode>("recalc");
  const [replace, setReplace] = useState(false);
  const inStages = (v: Variant | undefined) => (v?.scenes ?? []).filter((x) => stages.includes(x.stage ?? null));
  const count = inStages(src).length;
  const hasOwn = inStages(to).length > 0;
  const routeCount = src?.routes?.length ?? 0;
  const ok = () => {
    if (!src || !count) return;
    p.onCopy({ from: src.id, to: p.to, stages, routes: routes && routeCount > 0, layout: src && sameStage(src, to) ? "keep" : layout, replace: hasOwn && replace });
  };
  useDialogKeys(ok, p.onClose);
  const size = src ? shotText(src) : "";
  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="l"
      icon={<Icon name="copy" size={20} />}
      iconTone="info"
      title={`Скопировать в «${to.title}» из устройства`}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="primary" disabled={!count} onClick={ok}>{`Скопировать ${plural(count, SCENES)}`}</Button>
        </>
      )}
    >
      <div className="tb-simed-stack">
        <div className="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-4">
          <div className="tb-simed-stack">
            <FormField label="Откуда">
              <Select
                size="s"
                fullWidth
                aria-label="Откуда"
                portal
                options={sources.map((v) => ({ value: v.id, label: `${v.title} · ${shotText(v)}` }))}
                value={from}
                onChange={setFrom}
              />
            </FormField>
            {(s.stages ?? []).length > 0 && (
              <FormField label="Этапы">
                <div className="ou-stack ou-stack--gap-1">
                  {(s.stages ?? []).map((st) => (
                    <Checkbox
                      key={st.id}
                      label={`${st.title} · сцен ${(src?.scenes ?? []).filter((x) => x.stage === st.id).length}`}
                      checked={stages.includes(st.id)}
                      onChange={(e) => setStages(e.target.checked ? stageKeys.filter((k) => k === st.id || stages.includes(k)) : stages.filter((k) => k !== st.id))}
                    />
                  ))}
                </div>
              </FormField>
            )}
            <Checkbox
              label={`Маршруты · ${routeCount}`}
              description="Вехи переносятся вместе со сценами и зонами, на которых стоят"
              checked={routes && routeCount > 0}
              disabled={!routeCount}
              onChange={(e) => setRoutes(e.target.checked)}
            />
          </div>
          <div className="tb-simed-stack">
            {src && !sameStage(src, to) && (
              <RadioGroup<LayoutMode>
                legend="Разметка на экране другого размера"
                value={layout}
                onChange={setLayout}
                options={[
                  { value: "recalc", label: `Пересчитать под ${shotText(to)}`, description: "Зоны, места полей и элементы масштабируются под новый размер" },
                  { value: "keep", label: "Оставить как есть", description: `Координаты остаются от ${size}` },
                  { value: "clear", label: "Очистить", description: "Сцены копируются только со скриншотами: зоны, места полей, сочетания клавиш и другие элементы ставите заново" },
                ]}
              />
            )}
            <RadioGroup<"add" | "replace">
              legend="Если в этапе уже есть сцены"
              hint={hasOwn ? undefined : `У «${to.title}» сцен пока нет`}
              value={replace && hasOwn ? "replace" : "add"}
              onChange={(v) => setReplace(v === "replace")}
              options={[
                { value: "add", label: "Добавить к имеющимся", disabled: !hasOwn },
                { value: "replace", label: "Заменить", disabled: !hasOwn },
              ]}
            />
          </div>
        </div>
        {src && !sameStage(src, to) && (
          <Text variant="caption" tone="muted">
            {`Сцены копируются целиком: скриншоты, зоны, места полей, элементы, реакции. Скриншоты остаются ${size} — пока их не заменят на ${shotText(to)}, каждая такая сцена даёт предупреждение проверки`}
          </Text>
        )}
      </div>
    </ModalDialog>
  );
}

/** Props of {@link MirrorDialog}. */
export interface MirrorDialogProps {
  scene: string;
  stage?: string;
  from: string;
  to: string[];
  onCreate: () => void;
  onClose: () => void;
}

/**
 * «Создать такую же сцену у «Ноутбук»?» (card 9.7), after a scene is added on one of several devices.
 *
 * @param p - The scene, the devices and the answers.
 * @returns The window.
 */
export function MirrorDialog(p: MirrorDialogProps) {
  useDialogKeys(p.onCreate, p.onClose);
  const names = p.to.map((t) => `«${t}»`).join(", ");
  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="m"
      icon={<Icon name="info" size={20} />}
      iconTone="info"
      title={`Создать такую же сцену у ${names}?`}
      description={`Сцена «${p.scene}» добавлена${p.stage ? ` в этап «${p.stage}»` : ""} устройства «${p.from}».`}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Не создавать</Button>
          <Button variant="primary" onClick={p.onCreate}>Создать</Button>
        </>
      )}
    />
  );
}

/** Props of {@link PasteRecalcDialog}. */
export interface PasteRecalcDialogProps {
  count: number;
  from: Variant;
  to: Variant;
  onRecalc: () => void;
  onKeep: () => void;
  onClose: () => void;
}

/**
 * «Пересчитать координаты?» (card 9.8): scenes copied on another device pasted into a device of another size.
 *
 * @param p - The paste and the answers.
 * @returns The window.
 */
export function PasteRecalcDialog(p: PasteRecalcDialogProps) {
  useDialogKeys(p.onRecalc, p.onClose);
  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="m"
      icon={<Icon name="info" size={20} />}
      iconTone="info"
      title="Пересчитать координаты?"
      description={`Вставляется ${plural(p.count, ["сцена", "сцены", "сцен"])} с «${p.from.title}» (${shotText(p.from)}) в «${p.to.title}» (${shotText(p.to)}). Зоны, места полей и элементы можно пересчитать под новый размер.`}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onKeep}>Не пересчитывать</Button>
          <Button variant="primary" onClick={p.onRecalc}>Пересчитать</Button>
        </>
      )}
    />
  );
}

/** Props of {@link PasteClearDialog}. */
export interface PasteClearDialogProps {
  count: number;
  to: Variant;
  layout: LayoutCount;
  onClear: () => void;
  onKeep: () => void;
  onClose: () => void;
}

/**
 * «Очистить разметку в копиях?» (card 9.9), after «Не пересчитывать».
 *
 * @param p - The paste, its markup and the answers.
 * @returns The window.
 */
export function PasteClearDialog(p: PasteClearDialogProps) {
  useDialogKeys(p.onClear, p.onClose);
  const l = p.layout;
  const parts = [
    plural(l.zones, ["зона", "зоны", "зон"]),
    plural(l.fields, ["место поля", "места полей", "мест полей"]),
    plural(l.elements, ["элемент", "элемента", "элементов"]),
    plural(l.keys, ["сочетание клавиш", "сочетания клавиш", "сочетаний клавиш"]),
  ];
  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="m"
      icon={<Icon name="triangle-alert" size={20} />}
      iconTone="warning"
      title="Очистить разметку в копиях?"
      description={`Координаты не пересчитаны и не совпадут со скриншотами ${shotText(p.to)}. В ${plural(p.count, ["сцене", "сценах", "сценах"])}: ${parts.join(", ")}.`}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onKeep}>Оставить как есть</Button>
          <Button variant="primary" onClick={p.onClear}>Очистить</Button>
        </>
      )}
    />
  );
}
