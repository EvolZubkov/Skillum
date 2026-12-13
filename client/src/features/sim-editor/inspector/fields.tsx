/**
 * @module features/sim-editor/inspector/fields
 * @description The fields the inspector edits with: a text field applied on leaving it or Enter (Esc returns the stored
 * value), its number form for coordinates and sizes, and the four fields «X», «Y», «Ш», «В» of a frame. A wrong value
 * stays in the field with the message under it and is not applied (plan Э3, task 7).
 */
import { useEffect, useRef, useState } from "react";
import { Input } from "@skillum/ui-kit";
import type { Box } from "@shared/sim/contract";
import { numberError } from "./facts";

/** Props of {@link CommitInput}. */
export interface CommitInputProps {
  value: string;
  label: string;
  /** Applies the value; a returned string is the message under the field, and the typed value stays. */
  onCommit: (v: string) => string | null | void;
  /** The short affix before the value: «X», «Y». */
  prefix?: string;
  /** Fixed width of the field. */
  width?: number;
  /** What an empty field says. */
  placeholder?: string;
  /** In-place renaming (F2): the field takes the focus with its text selected, and ends by `onDone`. */
  inPlace?: boolean;
  /** The field takes the focus with its text selected when it appears: the title of a just added object. */
  focusOnMount?: boolean;
  /** In place: the value was applied, Esc was pressed, or the field was left. */
  onDone?: () => void;
}

/**
 * A text field applied on leaving it or Enter; Esc returns the stored value and drops the message.
 *
 * @param p - The value and what applies it.
 * @returns The field.
 */
export function CommitInput(p: CommitInputProps) {
  const [draft, setDraft] = useState(p.value);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { setDraft(p.value); setError(null); }, [p.value]);
  useEffect(() => { if (p.inPlace) { ref.current?.focus(); ref.current?.select(); } }, [p.inPlace]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the field appears
  useEffect(() => { if (p.focusOnMount) { ref.current?.focus(); ref.current?.select(); } }, []);
  /**
   * Applies the typed value.
   *
   * @param leaving - The field was left: in place, a wrong value is dropped and the renaming ends.
   */
  const commit = (leaving = false) => {
    if (draft === p.value) { setError(null); if (p.inPlace) p.onDone?.(); return; }
    const e = p.onCommit(draft);
    const msg = typeof e === "string" ? e : null;
    setError(msg);
    if (p.inPlace && (!msg || leaving)) p.onDone?.();
  };
  const input = (
    <Input
      ref={ref}
      size="s"
      aria-label={p.label}
      value={draft}
      prefix={p.prefix}
      placeholder={p.placeholder}
      error={error ?? undefined}
      fullWidth
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => commit(true)}
      onClick={p.inPlace ? (e) => e.stopPropagation() : undefined}
      onKeyDown={(e) => {
        if (p.inPlace) e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); commit(); }
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setDraft(p.value); setError(null); p.onDone?.(); }
      }}
    />
  );
  return p.width ? <div style={{ width: p.width }}>{input}</div> : input;
}

/** Props of {@link NumberField}. */
export interface NumberFieldProps {
  value: number;
  label: string;
  prefix?: string;
  /** A width or a height: the value must be greater than zero. */
  positive?: boolean;
  width?: number;
  /** Applies a valid number. */
  onCommit: (n: number) => void;
}

/**
 * A whole number applied on leaving the field or Enter.
 *
 * @param p - The value and what applies it.
 * @returns The field.
 */
export function NumberField(p: NumberFieldProps) {
  return (
    <CommitInput
      value={String(p.value)}
      label={p.label}
      prefix={p.prefix}
      width={p.width}
      onCommit={(v) => {
        const e = numberError(v, p.positive);
        if (e) return e;
        p.onCommit(Number(v.trim()));
        return null;
      }}
    />
  );
}

/**
 * The four fields of a frame, two by two, as the wireframe draws them.
 *
 * @param p - The frame and what applies a change of it.
 * @returns The fields.
 */
export function FrameFields(p: { box: Box; onCommit: (b: Box) => void }) {
  const b = p.box;
  return (
    <div className="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-1">
      <NumberField value={b.x} label="X" prefix="X" onCommit={(x) => p.onCommit({ ...b, x })} />
      <NumberField value={b.y} label="Y" prefix="Y" onCommit={(y) => p.onCommit({ ...b, y })} />
      <NumberField value={b.w} label="Ш" prefix="Ш" positive onCommit={(w) => p.onCommit({ ...b, w })} />
      <NumberField value={b.h} label="В" prefix="В" positive onCommit={(h) => p.onCommit({ ...b, h })} />
    </div>
  );
}
