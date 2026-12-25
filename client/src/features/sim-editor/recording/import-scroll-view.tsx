/**
 * @module features/sim-editor/recording/import-scroll-view
 * @description The centre of the import window for a wheel series, plan of the recording import, stage И4, task Р25
 * (card 19.38): on the left the first frame of the series with the scrolled area, fitted by dragging, by its handles
 * and by the arrows of the window (`./import-window`); on the right the panorama stitched from the area of every frame,
 * to look at only — the seams as thin lines with the frame that begins there, no selected seam, no handles — and the
 * state of the stitch under it. The stitch is the core of step 10 (`media/stitch`), the frame is the one of the window
 * (`./import-frame`). The properties of the series — {@link SeriesPanel}.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button, IconButton, Tag, Text } from "@skillum/ui-kit";
import { pixelsCanvas } from "../fragment/encode";
import { stitchSeries, type Stitched } from "../media/stitch";
import { Icon } from "../window/icons";
import type { Analysis } from "./analyse";
import type { Rect } from "./compare";
import { FrameEdit } from "./import-frame";
import type { FramePoint } from "./import-places";
import type { NameField, RoleKind, RoleSelect } from "./import-rows";
import { AREA_HINT, AREA_NOTE, type SeriesView } from "./import-scroll";
import { Field, Head, KeyValues, NameInput, RectField, RoleField } from "./import-side";
import type { RecSeries } from "./roles";
import type { RecFrame } from "./schema";

/**
 * The panorama of a series as the analysis stitches it now: the area and the seams of the series, the frames decoded
 * again. A later series or area wins over an earlier one still decoding.
 *
 * @param analysis - The analysis: the pixels of the frames.
 * @param series - The series, or null.
 * @returns The panorama, or null while it is stitched or when it makes none.
 */
export function useSeriesPanorama(analysis: Analysis, series: RecSeries | null): Stitched | null {
  const [pano, setPano] = useState<Stitched | null>(null);
  const key = series
    ? `${series.stitch.join(",")}:${Object.values(series.area).join(",")}:`
      + series.seams.map((s) => s.shift).join(",")
    : "";
  useEffect(() => {
    setPano(null);
    if (!series || series.still) return undefined;
    let live = true;
    void (async () => {
      const px = await Promise.all(series.stitch.map(analysis.pixels));
      if (!live || px.some((p) => !p)) return;
      const shifts = series.seams.map((s) => s.shift);
      setPano(stitchSeries(px.map((p) => p!), series.area, series.axis, shifts));
    })();
    return () => { live = false; };
  }, [key, analysis]); // eslint-disable-line react-hooks/exhaustive-deps
  return pano;
}

/** The panorama to look at: drawn into a canvas, the seams and the gaps over it. */
function PanoramaView({ pano, view }: { pano: Stitched; view: SeriesView }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { width: pw, height: ph } = pano.pixels;
  const axis = view.series.axis;
  useEffect(() => { if (canvas.current) pixelsCanvas(pano.pixels, canvas.current); }, [pano]);
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const along = (pos: number, size?: number): CSSProperties => (axis === "y"
    ? { left: 0, right: 0, top: pct(pos, ph), ...(size !== undefined ? { height: pct(size, ph) } : {}) }
    : { top: 0, bottom: 0, left: pct(pos, pw), ...(size !== undefined ? { width: pct(size, pw) } : {}) });
  return (
    <div className="tb-simed-pano tb-simed-pano--view" style={{ aspectRatio: `${pw} / ${ph}` }}>
      <canvas ref={canvas} className="tb-simed-pano__img" aria-label={`Панорама ${pw} × ${ph}`} />
      {pano.gaps.map((g) => (
        <div key={`g${g.after}`} className="tb-simed-pano__gap" style={along(g.from, g.length)}
          title={`Нет кадра: ${g.length} px списка не сняты`} />
      ))}
      {pano.seams.map((pos, i) => (
        <div key={`m${i}`} className={`tb-simed-pano__seam${axis === "x" ? " tb-simed-pano__seam--x" : ""}`}
          style={along(pos)}>
          <span><Tag tone="neutral" size="s">{`кадр ${view.series.stitch[i + 1]}`}</Tag></span>
        </div>
      ))}
    </div>
  );
}

/** Props of {@link SeriesCenter}. */
export interface SeriesCenterProps {
  view: SeriesView;
  /** The first frame of the series. */
  frame: RecFrame;
  url: string | undefined;
  pano: Stitched | null;
  /** The clicks and the turns of the wheel on the first frame. */
  points: readonly FramePoint[];
  onArea: (r: Rect) => void;
  /** Opens the stitching window of step 10 for the series (card 19.39). */
  onStitch: () => void;
}

/**
 * The first frame of a series with its area, the panorama beside it (card 19.38).
 *
 * @param p - The series, its first frame, the panorama and the handler of the area.
 * @returns The centre.
 */
export function SeriesCenter(p: SeriesCenterProps) {
  const { view, pano } = p;
  const s = view.status;
  return (
    <>
      <Text variant="body-s" tone="muted">
        {`Прокручиваемая область — одна на все кадры серии, ставится на первом, кадре ${view.first} · `
          + AREA_HINT}
      </Text>
      <div className="tb-simed-recseries">
        <div>
          <Text variant="body-s" tone="muted">{view.firstCaption}</Text>
          <FrameEdit
            frame={p.frame}
            url={p.url}
            places={[]}
            points={p.points}
            suggest={null}
            selected={null}
            hint={null}
            tool={null}
            canDraw={false}
            onTool={() => {}}
            onSelect={() => {}}
            onRect={(_, r) => p.onArea(r)}
            onDraw={() => {}}
            fragment={{ rect: view.rect, handles: true, label: "Прокручиваемая область" }}
          />
        </div>
        <div>
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--jc-between ou-stack--gap-2">
            <Text variant="body-s" tone="muted">
              {pano ? `Панорама ${pano.pixels.width} × ${pano.pixels.height} · кадры ${view.series.stitch.join(", ")}`
                : view.series.still ? "Панорамы нет" : "Склеиваю кадры…"}
            </Text>
            <IconButton
              icon={<Icon name="maximize-2" size={16} />}
              aria-label="Открыть панораму крупно"
              title="Открыть панораму крупно"
              size="xs"
              onClick={p.onStitch}
            />
          </div>
          <div className="tb-simed-panoview tb-simed-panoview--open" title="Открыть панораму крупно — окно склейки"
            onClick={p.onStitch}>
            {pano && <PanoramaView pano={pano} view={view} />}
          </div>
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
            <Icon name={s.icon} size={16} />
            <Text variant="body-s" tone={s.tone === "warning" ? "warning" : undefined}>{s.text}</Text>
          </div>
        </div>
      </div>
    </>
  );
}

/** Props of {@link SeriesPanel}. */
export interface SeriesPanelProps {
  view: SeriesView;
  /** The name of the row: «Элемент 001». */
  name: string;
  roles: RoleSelect | null;
  nameField: NameField | null;
  onRole: (value: RoleKind) => void;
  onArea: (r: Rect | null) => void;
  onName: (name: string) => void;
  /** «Открыть склейку…» (card 19.39). */
  onStitch: () => void;
}

/**
 * The properties of a wheel series (card 19.38): the head, the role, the scrolled area, the name of the element, the
 * series itself and the stitch.
 *
 * @param p - The series and the handlers.
 * @returns The properties.
 */
export function SeriesPanel(p: SeriesPanelProps) {
  const { view } = p;
  return (
    <div className="ou-stack ou-stack--gap-4">
      <Head head={{ path: "Запись › Элемент", title: p.name, meta: "", windowTitle: view.meta }} path />
      {p.roles && <RoleField select={p.roles} desc={view.roleDesc} onPick={p.onRole} />}
      <RectField
        label="Прокручиваемая область"
        rect={view.rect}
        found={view.foundText}
        fitted={view.fitted}
        back="Вернуть найденную область"
        desc={AREA_NOTE}
        onRect={p.onArea}
        onReset={() => p.onArea(null)}
      />
      {p.nameField && <NameInput field={p.nameField} onName={p.onName} />}
      <Field label="Серия прокрутки"><KeyValues rows={view.lines} /></Field>
      <Field label="Склейка" desc="Порядок кадров, флажки «в склейке» и швы правятся в окне склейки, как в шаге 10">
        <div>
          <Button variant="secondary" size="s" leadingIcon={<Icon name="images" />} onClick={p.onStitch}>
            Открыть склейку…
          </Button>
        </div>
      </Field>
    </div>
  );
}
