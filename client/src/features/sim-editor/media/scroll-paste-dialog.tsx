/**
 * @module features/sim-editor/media/scroll-paste-dialog
 * @description The window «Изображение длиннее сцены» (step 10, card 18.1): an image longer than the scene along one
 * axis — a full-page shot of a long list — is put on the scene as a scrolling element, the first offer, or fitted as
 * a screenshot of another size is (card 12.12): «Вписать с полями» or «Растянуть с обрезкой». The preview draws the
 * scene with the frame from the point of the paste to the edge of the scene and the panorama pale beyond it; the summary
 * names the axis, the frame, the tiles — an image longer than 3840 px goes to the gallery in parts — and the folder.
 * «Вставить» (Enter) or «Отмена» (Esc).
 */
import { useEffect, useState } from "react";
import { Button, ModalDialog, SegmentedControl, Text } from "@skillum/ui-kit";
import type { Box, ScrollAxis } from "@shared/sim/contract";
import { MAX_IMAGE_SIDE } from "@shared/sim/limits";
import { longFrame, tileSpans } from "../document/scroll-objects";
import { Icon } from "../window/icons";
import { fitFrame, type FitMode } from "./replace";

/** How a long image is put on the scene. */
export type LongPasteMode = "scroll" | FitMode;

/** Props of {@link ScrollPasteDialog}. */
export interface ScrollPasteDialogProps {
  /** The image: its name, size and address for the preview. */
  image: { name: string; src: string; w: number; h: number };
  /** The size of the scene. */
  scene: { w: number; h: number };
  /** The screenshot of the scene, for the preview. */
  sceneShot?: string;
  /** The point of the paste. */
  at: [number, number];
  /** The axis of the scroll: the longer excess over the scene. */
  axis: ScrollAxis;
  /** The gallery folder the tiles go to. */
  folderTitle: string;
  onInsert: (mode: LongPasteMode, frame: Box) => void;
  onClose: () => void;
}

/**
 * The summary of a paste as a scrolling element (card 18.1).
 *
 * @param p - The image, the scene, the axis and the folder.
 * @param frame - The frame.
 * @returns The rows: what and how.
 */
export function longPasteRows(p: Pick<ScrollPasteDialogProps, "image" | "axis" | "folderTitle">, frame: Box): [string, string][] {
  const y = p.axis === "y";
  const spans = tileSpans(y ? p.image.h : p.image.w, MAX_IMAGE_SIDE);
  const sizes = spans.map((s) => (y ? `${p.image.w} × ${s.length}` : `${s.length} × ${p.image.h}`));
  return [
    ["Прокрутка", y ? "по вертикали — изображение длиннее сцены по высоте" : "по горизонтали — изображение длиннее сцены по ширине"],
    ["Рамка", `${frame.w} × ${frame.h} от точки вставки до ${y ? "нижнего" : "правого"} края сцены; подгоните её маркерами на холсте`],
    ["Плитки", spans.length > 1
      ? `${spans.length}: ${sizes.join(" и ")} — изображение длиннее ${MAX_IMAGE_SIDE} px и ляжет в галерею частями`
      : `1: ${sizes[0]}`],
    ["Папка", p.folderTitle],
  ];
}

/** The window of a long image pasted onto a scene. */
export function ScrollPasteDialog(p: ScrollPasteDialogProps) {
  const [mode, setMode] = useState<LongPasteMode>("scroll");
  const whole: Box = { x: 0, y: 0, w: p.scene.w, h: p.scene.h };
  const frame = mode === "scroll" ? longFrame(p.image, p.scene, p.at, p.axis) : fitFrame(whole, p.image, mode);
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const box = (b: Box): React.CSSProperties => ({
    position: "absolute", left: pct(b.x, p.scene.w), top: pct(b.y, p.scene.h), width: pct(b.w, p.scene.w), height: pct(b.h, p.scene.h),
  });
  const pano: Box = { x: frame.x, y: frame.y, w: p.image.w, h: p.image.h };
  const insert = () => p.onInsert(mode, frame);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); p.onClose(); }
      if (e.key === "Enter" && !(e.target as HTMLElement | null)?.closest("button")) { e.preventDefault(); e.stopPropagation(); insert(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="l"
      icon={<Icon name={p.axis === "y" ? "arrow-down-up" : "arrow-left-right"} size={20} />}
      iconTone="info"
      title="Изображение длиннее сцены"
      description={`${p.image.name} — ${p.image.w} × ${p.image.h}, сцена — ${p.scene.w} × ${p.scene.h}`}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="primary" leadingIcon={<Icon name="clipboard-paste" />} autoFocus onClick={insert}>Вставить</Button>
        </>
      )}
    >
      <div className="ou-stack ou-stack--gap-4">
        <SegmentedControl<LongPasteMode>
          size="s"
          stretch
          aria-label="Как вставить"
          value={mode}
          onChange={setMode}
          items={[
            { value: "scroll", label: "Прокручиваемый элемент" },
            { value: "fit", label: "Вписать с полями" },
            { value: "fill", label: "Растянуть с обрезкой" },
          ]}
        />
        <div className="tb-simed-canvas" style={{ position: "relative", overflow: "hidden", aspectRatio: `${p.scene.w} / ${p.scene.h}` }}>
          {p.sceneShot && <img className="tb-simed-el" src={p.sceneShot} alt="" draggable={false} style={box(whole)} />}
          {mode === "scroll" ? (
            <>
              <img className="tb-simed-el tb-simed-scroll__ghost" src={p.image.src} alt="" draggable={false} style={box(pano)} />
              <div className="tb-simed-scroll is-selected" style={box(frame)}>
                <img
                  className="tb-simed-scroll__tile"
                  src={p.image.src}
                  alt=""
                  draggable={false}
                  style={{ position: "absolute", left: 0, top: 0, width: pct(p.image.w, frame.w), height: pct(p.image.h, frame.h) }}
                />
              </div>
            </>
          ) : <img className="tb-simed-el" src={p.image.src} alt="" draggable={false} style={box(frame)} />}
        </div>
        {mode === "scroll" ? (
          <div className="ou-lgrid ou-lgrid--gap-1" style={{ gridTemplateColumns: "auto minmax(0,1fr)", columnGap: "var(--ou-space-4)" }}>
            {longPasteRows(p, frame).map(([a, b]) => (
              <span key={a} style={{ display: "contents" }}>
                <Text variant="body-s" tone="muted">{a}</Text>
                <Text variant="body-s">{b}</Text>
              </span>
            ))}
          </div>
        ) : (
          <Text variant="body-s" tone="muted">Как скриншот другого размера: пропорции изображения не искажаются</Text>
        )}
      </div>
    </ModalDialog>
  );
}
