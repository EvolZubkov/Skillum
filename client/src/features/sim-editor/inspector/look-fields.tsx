/**
 * @module features/sim-editor/inspector/look-fields
 * @description The fields of the look of the information system (cards 8.7 – 8.12): a colour with the pipette
 * (decision Э4-9) and «Вернуть как в сценарии» (decision Э4-8), a whole number that may stay empty, the buttons of the
 * face and the alignment, and the list of fonts — the scenario's, the Windows ones, and a name typed by the author
 * (card 8.11).
 */
import { ColorPicker, FormField, IconButton, Select, type SelectOption } from "@skillum/ui-kit";
import type { Scenario, TextStyle } from "@shared/sim/contract";
import { WINDOWS_FONT_NAMES } from "@shared/sim/validate";
import { fontFamilies } from "../document/look";
import { Icon } from "../window/icons";
import { CommitInput } from "./fields";

/** The pipette of the window (card 8.8): which colour field takes a colour from the canvas. */
export interface Pipette {
  /** The key of the field the pipette is on, or `null`. */
  key: string | null;
  /** Turns the pipette on for a field, or off when it is on for it already. */
  toggle: (key: string, take: (color: string) => void) => void;
}

/** «Вернуть как в сценарии» (decision Э4-8). */
export const RESET_LABEL = "Вернуть как в сценарии";

/** The pipette button. */
export const PIPETTE_LABEL = "Взять цвет со сцены";

/**
 * «Вернуть как в сценарии»: the reset button of a value of its own.
 *
 * @param p - What it does.
 * @returns The button.
 */
export function ResetButton({ onClick }: { onClick: () => void }) {
  return <IconButton icon={<Icon name="rotate-ccw" size={14} />} aria-label={RESET_LABEL} title={RESET_LABEL} size="s" onClick={onClick} />;
}

/** Props of {@link ColorField}. */
export interface ColorFieldProps {
  label: string;
  /** The accessible name when it differs from the label: «Цвет» of two sections. */
  ariaLabel?: string;
  /** `#RRGGBB`: the own value, or the one it falls back to. */
  value: string;
  onChange: (color: string) => void;
  /** The key of the field for the pipette; no pipette without it. */
  pipetteKey?: string;
  pipette?: Pipette;
  /** A value of its own over the scenario's: «Вернуть как в сценарии». */
  onReset?: () => void;
  /** «Без цвета» in the palette: a border or a background may be `transparent` (decision 144). */
  allowTransparent?: boolean;
}

/**
 * A colour: the palette with the hex, the pipette and, for a value of its own, «Вернуть как в сценарии».
 *
 * @param p - The value and what changes it.
 * @returns The field.
 */
export function ColorField(p: ColorFieldProps) {
  const key = p.pipetteKey;
  const picking = !!key && p.pipette?.key === key;
  return (
    <FormField label={p.label}>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <ColorPicker
          value={p.value}
          aria-label={p.ariaLabel ?? p.label}
          allowTransparent={p.allowTransparent}
          valueLabel={p.value === "transparent" ? "нет" : undefined}
          onChange={(c) => {
            if (/^#[0-9A-Fa-f]{6}$/.test(c)) p.onChange(c.toUpperCase());
            else if (p.allowTransparent && c === "transparent") p.onChange(c);
          }}
        />
        {key && p.pipette && (
          <IconButton
            icon={<Icon name="pipette" size={14} />}
            aria-label={PIPETTE_LABEL}
            title={PIPETTE_LABEL}
            size="s"
            active={picking}
            onClick={() => p.pipette!.toggle(key, p.onChange)}
          />
        )}
        {p.onReset && <ResetButton onClick={p.onReset} />}
      </div>
    </FormField>
  );
}

/** Props of {@link OptNumberField}. */
export interface OptNumberFieldProps {
  label: string;
  ariaLabel?: string;
  /** The own value; empty — the placeholder says what it falls back to. */
  value: number | undefined;
  placeholder?: string;
  min: number;
  max: number;
  /** Applies a number, or `undefined` for an emptied field. */
  onCommit: (n: number | undefined) => void;
  onReset?: () => void;
}

/**
 * The message of a number out of its range.
 *
 * @param min - The least.
 * @param max - The greatest.
 * @returns «Целое число от 0 до 200».
 */
export const rangeError = (min: number, max: number) => `Целое число от ${min} до ${max}`;

/**
 * A whole number that may stay empty.
 *
 * @param p - The value, its range and what applies it.
 * @returns The field.
 */
export function OptNumberField(p: OptNumberFieldProps) {
  const input = (
    <CommitInput
      value={p.value === undefined ? "" : String(p.value)}
      label={p.ariaLabel ?? p.label}
      placeholder={p.placeholder}
      onCommit={(v) => {
        const t = v.trim();
        if (!t) { p.onCommit(undefined); return null; }
        const n = Number(t);
        if (!Number.isInteger(n) || n < p.min || n > p.max) return rangeError(p.min, p.max);
        p.onCommit(n);
        return null;
      }}
    />
  );
  return (
    <FormField label={p.label}>
      {p.onReset ? (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <div className="ou-grow">{input}</div>
          <ResetButton onClick={p.onReset} />
        </div>
      ) : input}
    </FormField>
  );
}

/** Props of {@link FaceAlign}. */
export interface FaceAlignProps {
  style: TextStyle;
  onChange: (patch: Partial<Pick<TextStyle, "bold" | "italic" | "align">>) => void;
  onReset?: () => void;
}

const ALIGNS: { value: NonNullable<TextStyle["align"]>; label: string; icon: string }[] = [
  { value: "left", label: "По левому краю", icon: "text-align-start" },
  { value: "center", label: "По центру", icon: "text-align-center" },
  { value: "right", label: "По правому краю", icon: "text-align-end" },
];

/**
 * «Начертание и выравнивание»: bold and italic, and one of three alignments.
 *
 * @param p - The effective style and what changes it.
 * @returns The field.
 */
export function FaceAlign(p: FaceAlignProps) {
  const align = p.style.align ?? "left";
  return (
    <FormField label="Начертание и выравнивание">
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
        <div className="ou-iconbtn-group">
          <IconButton icon={<Icon name="bold" size={16} />} aria-label="Полужирный (Ctrl+B)" title="Полужирный (Ctrl+B)" active={!!p.style.bold} onClick={() => p.onChange({ bold: !p.style.bold })} />
          <IconButton icon={<Icon name="italic" size={16} />} aria-label="Курсив (Ctrl+I)" title="Курсив (Ctrl+I)" active={!!p.style.italic} onClick={() => p.onChange({ italic: !p.style.italic })} />
        </div>
        <div className="ou-iconbtn-group">
          {ALIGNS.map((a) => (
            <IconButton key={a.value} icon={<Icon name={a.icon} size={16} />} aria-label={a.label} title={a.label} active={align === a.value} onClick={() => p.onChange({ align: a.value })} />
          ))}
        </div>
        {p.onReset && <ResetButton onClick={p.onReset} />}
      </div>
    </FormField>
  );
}

/** The value of «Как в сценарии» in the list of a place. */
const INHERIT = "\u0000inherit";

/** The font the player writes with when the scenario names none. */
export const PLAYER_FONT = "Segoe UI";

/** Props of {@link FontSelect}. */
export interface FontSelectProps {
  scenario: Scenario;
  label: string;
  /** The own font, or `undefined`. */
  value: string | undefined;
  /** Only the Windows fonts: «Запасной шрифт». */
  systemOnly?: boolean;
  /** A place: the first row is «Как в сценарии · …», and an empty value says so (card 8.10). */
  inherited?: string;
  placeholder?: string;
  onChange: (font: string | undefined) => void;
}

/**
 * A font: the scenario's, the Windows ones, «Как в сценарии» of a place, and a typed name not in the list — «Такого
 * шрифта нет в списке» and «Использовать «…»» (card 8.11).
 *
 * @param p - The value and what changes it.
 * @returns The list.
 */
export function FontSelect(p: FontSelectProps) {
  const own = p.systemOnly ? [] : fontFamilies(p.scenario);
  const options: SelectOption[] = [];
  if (p.inherited !== undefined) options.push({ value: INHERIT, label: `Как в сценарии · ${p.inherited}` });
  for (const f of own) options.push({ value: f, label: f, group: "Шрифты сценария" });
  for (const f of WINDOWS_FONT_NAMES) if (!own.includes(f)) options.push({ value: f, label: f, group: "Системные" });
  if (p.value && !options.some((o) => o.value === p.value)) options.push({ value: p.value, label: p.value, group: "Другие" });
  return (
    <Select
      size="s"
      fullWidth
      portal
      searchable
      aria-label={p.label}
      value={p.value}
      placeholder={p.inherited !== undefined ? `${p.inherited} · как в сценарии` : p.placeholder}
      options={options}
      emptyMessage="Такого шрифта нет в списке"
      createOption={{ label: (q) => <strong>{`Использовать «${q}»`}</strong>, onCreate: (q) => p.onChange(q) }}
      onChange={(v) => p.onChange(v === INHERIT ? undefined : v)}
    />
  );
}
