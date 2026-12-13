/**
 * @module features/sim-editor/media/fit-dialog
 * @description The window «Размер не совпадает со сценой» (card 12.12): how to put an image of another size into the
 * place — «Вписать с полями» or «Растянуть с обрезкой» — with a preview where the margins or the cut are plain to
 * see and a line with their size, and the warning of decision Э3-15 that zones and elements stay where they are.
 * «Заменить» (Enter) or «Отмена» (Esc). The proportions of the image are never distorted.
 */
import { useEffect, useState } from "react";
import { Button, ModalDialog, SegmentedControl, Text } from "@skillum/ui-kit";
import type { Box } from "@shared/sim/contract";
import { Icon } from "../window/icons";
import { fitFrame, fitText, type FitMode, type Size } from "./replace";

/** The warning under the choice (decision Э3-15). */
export const STAY_WARNING = "Зоны и элементы останутся на месте: проверьте разметку";

/** Props of {@link FitDialog}. */
export interface FitDialogProps {
  /** The place the image goes into. */
  place: Box;
  /** The new image: its name, size and address. */
  image: Size & { name: string; src: string };
  /** The screenshot of a scene, or another element. */
  sceneShot: boolean;
  onReplace: (mode: FitMode) => void;
  onClose: () => void;
}

/** The window of the way to fit an image of another size. */
export function FitDialog(p: FitDialogProps) {
  const [mode, setMode] = useState<FitMode>("fit");
  const f = fitFrame(p.place, p.image, mode);
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const box = (b: Box): React.CSSProperties => ({
    position: "absolute", left: pct(b.x - p.place.x, p.place.w), top: pct(b.y - p.place.y, p.place.h), width: pct(b.w, p.place.w), height: pct(b.h, p.place.h),
  });
  const margins: Box[] = mode === "fit" ? [
    { x: p.place.x, y: p.place.y, w: p.place.w, h: f.y - p.place.y },
    { x: p.place.x, y: f.y + f.h, w: p.place.w, h: p.place.y + p.place.h - f.y - f.h },
    { x: p.place.x, y: f.y, w: f.x - p.place.x, h: f.h },
    { x: f.x + f.w, y: f.y, w: p.place.x + p.place.w - f.x - f.w, h: f.h },
  ].filter((b) => b.w > 0 && b.h > 0) : [];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); p.onClose(); }
      if (e.key === "Enter" && !(e.target as HTMLElement | null)?.closest("button")) { e.preventDefault(); e.stopPropagation(); p.onReplace(mode); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [p, mode]);

  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="l"
      icon={<Icon name="triangle-alert" size={20} />}
      iconTone="warning"
      title={p.sceneShot ? "Размер не совпадает со сценой" : "Размер не совпадает с элементом"}
      description={`${p.image.name} — ${p.image.w} × ${p.image.h}, ${p.sceneShot ? "сцена" : "элемент"} — ${p.place.w} × ${p.place.h}`}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="primary" leadingIcon={<Icon name="replace" />} autoFocus onClick={() => p.onReplace(mode)}>Заменить</Button>
        </>
      )}
    >
      <div className="ou-stack ou-stack--gap-4">
        <SegmentedControl<FitMode>
          size="s"
          stretch
          aria-label="Как вписать"
          value={mode}
          onChange={setMode}
          items={[{ value: "fit", label: "Вписать с полями" }, { value: "fill", label: "Растянуть с обрезкой" }]}
        />
        <div className="tb-simed-canvas" style={{ position: "relative", overflow: "hidden", aspectRatio: `${p.place.w} / ${p.place.h}` }}>
          <img className="tb-simed-el" src={p.image.src} alt="" draggable={false} style={box(f)} />
          {margins.map((b, i) => <div key={i} className="tb-simed-margin" style={box(b)} />)}
        </div>
        <Text variant="body-s" tone="muted">{fitText(p.place, f, mode)}</Text>
        <div className="ou-banner ou-banner--warning ou-banner--sm" role="note">
          <span className="ou-banner__ico"><Icon name="triangle-alert" size={16} /></span>
          <div className="ou-banner__body"><div className="ou-banner__title">{STAY_WARNING}</div></div>
        </div>
      </div>
    </ModalDialog>
  );
}
