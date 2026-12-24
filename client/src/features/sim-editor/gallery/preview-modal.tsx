/**
 * @module features/sim-editor/gallery/preview-modal
 * @description The preview window of the gallery (card 12.9): the image fitted into the window, its size, folder and
 * place in the folder under the title, ← and → page through the images of the folder, the zoom — «Вписать» with the
 * scale it gives, 50, 100 and 200 %, «−» and «+» — and Esc closes. Only the view changes, never the document.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IconButton, ModalDialog, Select, Text } from "@skillum/ui-kit";
import type { MediaItem } from "@shared/sim/contract";
import { Icon } from "../window/icons";

/** The fixed scales of the zoom, percent. */
const STEPS = [25, 50, 75, 100, 150, 200, 300, 400];

/** Props of {@link PreviewModal}. */
export interface PreviewModalProps {
  /** The images of the folder, in the order of the tiles. */
  items: MediaItem[];
  /** The image shown. */
  index: number;
  /** The title of the folder. */
  folder: string;
  mediaUrl: (file: string) => string;
  onIndex: (i: number) => void;
  onClose: () => void;
}

/**
 * The next fixed scale from a scale.
 *
 * @param now - The scale, percent.
 * @param dir - `1` larger, `-1` smaller.
 * @returns The scale.
 */
export function zoomStep(now: number, dir: 1 | -1): number {
  if (dir > 0) return STEPS.find((x) => x > now) ?? STEPS[STEPS.length - 1];
  return [...STEPS].reverse().find((x) => x < now) ?? STEPS[0];
}

/** The preview window. */
export function PreviewModal(p: PreviewModalProps) {
  const m = p.items[p.index];
  const view = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [fit, setFit] = useState(100);
  const total = p.items.length;

  useLayoutEffect(() => {
    const el = view.current;
    if (!el || !m) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setFit(Math.max(1, Math.round(Math.min(r.width / m.w, r.height / m.h, 1) * 100)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [m]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc closes the window here, and goes no further: the window would take it for «Закрыть галерею».
      if (e.key === "Escape") { e.stopPropagation(); p.onClose(); return; }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowLeft" && p.index > 0) { e.preventDefault(); p.onIndex(p.index - 1); }
      if (e.key === "ArrowRight" && p.index < total - 1) { e.preventDefault(); p.onIndex(p.index + 1); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [p, total]);

  if (!m) return null;
  const pct = zoom === "fit" ? fit : zoom;
  const options = [
    { value: "fit", label: zoom === "fit" ? `Вписать · ${fit} %` : "Вписать в окно" },
    ...[50, 100, 200].map((x) => ({ value: String(x), label: `${x} %` })),
    ...(zoom !== "fit" && ![50, 100, 200].includes(zoom) ? [{ value: String(zoom), label: `${zoom} %` }] : []),
  ];
  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="xl"
      className="tb-simed-preview"
      title={m.title}
      description={`${m.w} × ${m.h} · ${p.folder} · ${p.index + 1} из ${total}`}
      footerAlign="between"
      footer={(
        <>
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
            <IconButton icon={<Icon name="chevron-left" size={16} />} aria-label="Предыдущее (←)" title="Предыдущее (←)" size="m" disabled={p.index === 0} onClick={() => p.onIndex(p.index - 1)} />
            <Text variant="body-s" tone="muted">{`${p.index + 1} из ${total}`}</Text>
            <IconButton icon={<Icon name="chevron-right" size={16} />} aria-label="Следующее (→)" title="Следующее (→)" size="m" disabled={p.index >= total - 1} onClick={() => p.onIndex(p.index + 1)} />
          </div>
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
            <IconButton icon={<Icon name="minus" size={16} />} aria-label="Уменьшить" title="Уменьшить" size="m" onClick={() => setZoom(zoomStep(pct, -1))} />
            <Select size="s" aria-label="Масштаб" value={String(zoom)} options={options} onChange={(v) => setZoom(v === "fit" ? "fit" : Number(v))} />
            <IconButton icon={<Icon name="plus" size={16} />} aria-label="Увеличить" title="Увеличить" size="m" onClick={() => setZoom(zoomStep(pct, 1))} />
          </div>
        </>
      )}
    >
      <div ref={view} className={`tb-simed-preview__view${zoom === "fit" ? "" : " is-zoomed"}`}>
        <img
          className="tb-simed-preview__img"
          src={p.mediaUrl(m.file)}
          alt=""
          style={zoom === "fit" ? undefined : { width: Math.round((m.w * zoom) / 100), height: Math.round((m.h * zoom) / 100) }}
        />
      </div>
    </ModalDialog>
  );
}
