/**
 * @module features/sim-editor/recording/import-device
 * @description The device and the scenario in the import window, plan of the recording import, stage И2, task Р17
 * (cards 19.42, 19.44–19.46): the banners over the list, the scale of a Wayland recording in the strip, the properties
 * of a part — «Куда лягут кадры», the name of a new device, «Как вписать» — and «Этап новых сцен».
 */
import type { ReactNode } from "react";
import { RadioGroup, SegmentedControl, Select, Tag, Text } from "@skillum/ui-kit";
import { CommitInput } from "../inspector/fields";
import { Icon } from "../window/icons";
import type { ImportBanner, PartHead, PartOption } from "./import-parts";
import { SCALES, percent } from "./import-parts";
import { Field } from "./import-side";

/** The banners over the list (cards 19.42, 19.44–19.46). */
export function Banners({ items }: { items: readonly ImportBanner[] }) {
  if (!items.length) return null;
  return (
    <div className="ou-stack ou-stack--gap-2">
      {items.map((b) => (
        <div key={b.desc} className={`ou-banner ou-banner--${b.tone} ou-banner--sm`} role="status">
          <span className="ou-banner__ico">
            <Icon name={b.tone === "warning" ? "triangle-alert" : "info"} size={16} />
          </span>
          <div className="ou-banner__body">
            {b.title && <div className="ou-banner__title">{b.title}</div>}
            <div className="ou-banner__desc">{b.desc}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** The scale of a recording without one, in the strip (card 19.45). */
export function ScaleLine(p: {
  dpr: number;
  screen: string;
  device: string;
  fits: boolean;
  onDpr: (dpr: number) => void;
}) {
  return (
    <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
      <span className="tb-simed-phead__ico"><Icon name="monitor" size={16} /></span>
      <Text variant="body-s">Масштаб экрана при записи</Text>
      <span className="tb-simed-recscale">
        <Select
          size="s"
          portal
          aria-label="Масштаб экрана при записи"
          value={String(p.dpr)}
          onChange={(v) => p.onDpr(Number(v))}
          options={SCALES.map((k) => ({ value: String(k), label: percent(k) }))}
        />
      </span>
      <Text variant="body-s">{`${p.screen} · ${p.device}`}</Text>
      {p.fits && <Tag size="s" tone="success">совпадает с кадрами</Tag>}
    </div>
  );
}

/** «Этап новых сцен» (card 19.42). */
export function StageField(p: {
  field: { value: string; options: { value: string; label: string }[]; desc: string };
  onStage: (stage: string) => void;
}) {
  return (
    <Field label="Этап новых сцен" desc={p.field.desc}>
      <Select
        size="s"
        fullWidth
        portal
        aria-label="Этап новых сцен"
        value={p.field.value}
        onChange={(v) => { if (v !== p.field.value) p.onStage(v); }}
        options={p.field.options}
      />
    </Field>
  );
}

/** Props of {@link PartPanel}. */
export interface PartPanelProps {
  head: PartHead;
  options: PartOption[];
  value: string;
  /** The name of the new device, when it is the choice. */
  name: string | null;
  /** How the part is fitted, when it is fitted. */
  how: "pad" | "crop" | null;
  onPick: (value: string) => void;
  onName: (name: string) => void;
  onHow: (how: "pad" | "crop") => void;
  /** «Этап новых сцен», or nothing. */
  stage?: ReactNode;
}

/**
 * The properties of a part of the recording (cards 19.44, 19.46).
 *
 * @param p - The head, the options and the handlers.
 * @returns The properties.
 */
export function PartPanel(p: PartPanelProps) {
  return (
    <div className="ou-stack ou-stack--gap-4">
      <div className="ou-stack ou-stack--gap-1">
        <Text variant="caption" tone="muted">{p.head.path}</Text>
        <h2 className="ou-text ou-text--heading-s">{p.head.title}</h2>
        <Text variant="body-s" tone="muted">{p.head.meta}</Text>
      </div>
      <RadioGroup
        name="rec-part-device"
        legend="Куда лягут кадры"
        value={p.value}
        onChange={p.onPick}
        options={p.options.map((o) => ({ value: o.value, label: o.label, description: o.desc }))}
      />
      {p.name !== null && (
        <Field label="Название устройства">
          <CommitInput value={p.name} label="Название устройства" onCommit={(v) => p.onName(v.trim())} />
        </Field>
      )}
      {p.how !== null && (
        <Field label="Как вписать">
          <SegmentedControl
            size="s"
            aria-label="Как вписать"
            value={p.how}
            items={[{ value: "pad", label: "С полями" }, { value: "crop", label: "С обрезкой" }]}
            onChange={(v) => p.onHow(v as "pad" | "crop")}
          />
        </Field>
      )}
      {p.stage}
    </div>
  );
}
