/**
 * @module features/sim-editor/media/stitch-dialog
 * @description The windows that stitch a panorama from a series of screenshots (step 10, cards 18.6–18.8).
 *
 * «Собрать панораму из скриншотов» (18.6) gathers the series: files from the disk and images of the gallery, in the
 * order they come and reordered by dragging; a frame of another size is refused with the reason, under two frames
 * «Склеить» stays unavailable. The files are only read in the browser — neither they nor the frames of the gallery go
 * into the scenario.
 *
 * «Склейка панорамы» (18.7, 18.8): on the left the frames with «в склейке» and how each joins the previous one, in the
 * middle the panorama in a column with its seams — where the new rows of a frame begin — that the mouse drags and
 * ↑↓ move by 1 px (with Shift by 10 px), on the right the name, the axis, the scrolled area — found by the shift of the
 * rows, shown and corrected on the first frame or by numbers — with what is left out, and the selected seam: its shift,
 * «Вернуть найденный сдвиг», the overlap and the share of matching rows, or the shifts of an ambiguous seam to choose
 * from. A gap stops «Создать элемент»; an ambiguous seam and a spot of one frame only warn.
 *
 * The frames stand in the order their content gives (card 18.15), whatever their names: the analysis runs over the set
 * of frames, not their order, and puts them by the places found. A frame the author dragged, in either window, or took
 * out of the stitch keeps its place. A frame taken while the list was repainting is marked and left out once; the
 * author may check it back, and then it joins its neighbours by its place. The computations are the pure functions of
 * `media/stitch`; this window only shows them.
 *
 * Opened from the recording import (stage И4, task Р26, card 19.39) with a `seed`, the window starts at the stitch with
 * the frames of a wheel series and what the author already did to them: no files, no name, no axis, the area in
 * numbers only — it stands on the frame of the import window; «Готово» hands every edit back, «Отмена» drops them, a
 * gap does not stop «Готово», the last two frames in the stitch keep their flags.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Banner, Button, Checkbox, FileItem, FormField, IconButton, Input, ModalDialog, SegmentedControl, Tag, Text,
} from "@skillum/ui-kit";
import type { Scenario, ScrollAxis } from "@shared/sim/contract";
import { aboutSize, loadPixels, pixelsCanvas } from "../fragment/encode";
import { fragmentZoomStep } from "../fragment/fragment-dialog";
import { moveFrame, resizeFrame, type FrameHandle } from "../fragment/frame";
import { FrameFields, NumberField } from "../inspector/fields";
import { Icon } from "../window/icons";
import { PickDialog } from "./pick-dialog";
import { loadImageFile } from "./slice";
import { naturalCompare } from "../document/ids";
import {
  analyseSeries, arrangeSeries, fitSeams, matchAt, sceneShot, stitchSeries, type FramePlace, type Pixels, type Rect,
  type SeriesAnalysis, type TornBand,
} from "./stitch";
import {
  applyFoundOrder, frameLabels, frameMeta, insertByName, moveInSeries, orderNote, problemSeam, resultLine, seamLabel, seriesName, seriesSize,
  stitchProblems, tornNote, unbuiltLine, type SeriesFrame,
} from "./stitch-series";

/** What «Создать элемент» hands over. */
export interface StitchOutcome {
  name: string;
  axis: ScrollAxis;
  /** The scrolled area: the frame of the element, screen pixels. */
  area: Rect;
  panorama: Pixels;
  /** The still part of the screen, for «Вставка» on a scene without a screenshot. */
  sceneShot?: Pixels;
}

/** What the stitch of a wheel series of a recording is, and what the author did to it (task Р26, card 19.39). */
export interface StitchEdits {
  /** The keys of the frames in the order of the list, those out of the stitch too. */
  order: string[];
  /** The frames out of the stitch. */
  off: string[];
  /** The shifts the author set, by the pair of frames «a>b». */
  manual: Record<string, number>;
  /** The frames the author dragged: they keep their places over the order the content gives. */
  pinned: string[];
  /** The scrolled area the author set; null — the found one. */
  area: Rect | null;
}

/** The stitch of a wheel series the window opens with, from the recording import. */
export interface StitchSeed extends StitchEdits {
  /** The frames, in the order of `order`: the key, «Кадр 3», the address, the size and the time «0:07». */
  frames: SeriesFrame[];
  /** «3 кадра серии колеса · main.skrec · элемент «Элемент 001»». */
  subtitle: string;
  onDone: (edits: StitchEdits) => void;
}

/** Props of {@link StitchDialog}. */
export interface StitchDialogProps {
  /** The scenario whose gallery gives frames; absent with a `seed`. */
  scenario?: Scenario;
  /** The element the window was opened for; absent — «Вставка › Панорама из скриншотов…». */
  element?: string;
  sceneTitle: string;
  /** «Вставка» on a scene without a screenshot: the still part of the screen becomes it. */
  wantShot: boolean;
  mediaUrl?: (file: string) => string;
  /** Stores and places the panorama; `false` keeps the window open. Absent with a `seed`. */
  onCreate?: (r: StitchOutcome) => Promise<boolean>;
  onClose: () => void;
  /** The stitch of a wheel series of a recording (task Р26): the window opens at the stitch, «Готово» hands it back. */
  seed?: StitchSeed;
}

let serial = 0;
const nextKey = () => `frame-${(serial += 1)}`;

/** The eight markers of the area on the first frame, with where each sits in it, percent. */
const HANDLES: { h: FrameHandle; x: number; y: number }[] = [
  { h: "nw", x: 0, y: 0 }, { h: "n", x: 50, y: 0 }, { h: "ne", x: 100, y: 0 }, { h: "e", x: 100, y: 50 },
  { h: "se", x: 100, y: 100 }, { h: "s", x: 50, y: 100 }, { h: "sw", x: 0, y: 100 }, { h: "w", x: 0, y: 50 },
];

const pct = (v: number) => `${Math.round(v * 100)} %`;

/**
 * Reads files as frames of a series.
 *
 * @param files - The files.
 * @returns The frames and the names of the files the browser did not read.
 */
async function readFiles(files: readonly File[]): Promise<{ frames: SeriesFrame[]; refused: string[] }> {
  const frames: SeriesFrame[] = [];
  const refused: string[] = [];
  for (const file of files) {
    const img = await loadImageFile(file);
    if (img) frames.push({ key: nextKey(), name: file.name, src: img.src, w: img.w, h: img.h, own: true });
    else refused.push(file.name);
  }
  return { frames, refused };
}

/**
 * The line under the panorama of a recording's series (card 19.39): «Панорама 1517 × 708 · швов 2 · пятен и разрывов
 * нет».
 */
function seedLine(w: number, h: number, seams: number, gaps: number, spots: number): string {
  const bad = [gaps ? `разрывов ${gaps}` : "", spots ? `пятен ${spots}` : ""].filter(Boolean).join(", ");
  return `Панорама ${w} × ${h} · швов ${seams} · ${bad || "пятен и разрывов нет"}`;
}

/** Where a strip left out of the stitch lies next to the area. */
function sideOf(r: Rect, area: Rect): string {
  if (r.x >= area.x + area.w) return "справа";
  if (r.x + r.w <= area.x) return "слева";
  if (r.y + r.h <= area.y) return "сверху";
  return "снизу";
}

/** The windows of a stitch: the series first, then the stitch. */
export function StitchDialog(p: StitchDialogProps) {
  const seed = p.seed;
  const [phase, setPhase] = useState<"pick" | "stitch">(seed ? "stitch" : "pick");
  const [frames, setFrames] = useState<SeriesFrame[]>(seed?.frames ?? []);
  const [refused, setRefused] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [px, setPx] = useState<Record<string, Pixels>>({});
  const [off, setOff] = useState<ReadonlySet<string>>(new Set(seed?.off));
  const [axisPick, setAxisPick] = useState<ScrollAxis | null>(null);
  const [areaPick, setAreaPick] = useState<Rect | null>(seed?.area ?? null);
  const [areaDraft, setAreaDraft] = useState<Rect | null>(null);
  const [manual, setManual] = useState<Record<string, number>>(seed?.manual ?? {});
  const [byHand, setByHand] = useState<ReadonlySet<string>>(new Set());
  const [sel, setSel] = useState(0);
  const [name, setName] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [viewW, setViewW] = useState(0);
  const [size, setSize] = useState<string | undefined>(undefined);
  const [analysis, setAnalysis] = useState<SeriesAnalysis | null>(null);
  // Card 18.15: frames the author dragged keep their places; frames the author checked or unchecked are not unchecked
  // for him again; what the stitch says about a torn frame stays while the frame is out of the analysis.
  const [pinned, setPinned] = useState<ReadonlySet<string>>(new Set(seed?.pinned));
  const [offByHand, setOffByHand] = useState<ReadonlySet<string>>(new Set());
  const [torn, setTorn] = useState<ReadonlyMap<string, { ref?: string; bands: TornBand[] }>>(new Map());
  const [selTorn, setSelTorn] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceKey = useRef<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const shotImg = useRef<HTMLImageElement>(null);
  const seamDrag = useRef<{ i: number; key: string; start: number; from: number } | null>(null);
  const areaDrag = useRef<{ handle: FrameHandle | null; from: [number, number]; start: Rect } | null>(null);

  // The object addresses of the files are the window's: they go with it.
  const owned = useRef<SeriesFrame[]>([]);
  owned.current = frames;
  useEffect(() => () => { for (const f of owned.current) if (f.own) URL.revokeObjectURL(f.src); }, []);

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    const r = await readFiles([...list]);
    setRefused(r.refused);
    if (r.frames.length) setFrames((now) => insertByName(now, r.frames));
  };
  const replaceFile = async (list: FileList | null) => {
    const key = replaceKey.current;
    replaceKey.current = null;
    if (!list?.length || !key) return;
    const r = await readFiles([list[0]]);
    setRefused(r.refused);
    const next = r.frames[0];
    if (!next) return;
    setFrames((now) => now.map((f) => {
      if (f.key !== key) return f;
      if (f.own) URL.revokeObjectURL(f.src);
      return next;
    }));
  };
  const removeFrame = (key: string) => setFrames((now) => now.filter((f) => {
    if (f.key === key && f.own) URL.revokeObjectURL(f.src);
    return f.key !== key;
  }));

  // A dragged frame keeps the place it was dropped at, over the order the stitch finds (card 18.15).
  const dropAt = (to: number) => {
    if (dragFrom === null) return;
    const key = frames[dragFrom]?.key;
    if (key && dragFrom !== to) setPinned((now) => new Set(now).add(key));
    setFrames((now) => moveInSeries(now, dragFrom, to));
    setDragFrom(null);
  };

  const sizes = seriesSize(frames);
  const incl = frames.filter((f) => !off.has(f.key));
  const inclKey = incl.map((f) => f.key).join("|");
  const ready = phase === "stitch" && incl.length >= 2 && incl.every((f) => px[f.key]);
  const pixels = useMemo(() => incl.map((f) => px[f.key]), [inclKey, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  // The analysis sees the set of frames by their names, not the order they stand in: putting them in order does not
  // start it again.
  const analysed = useMemo(() => incl.slice().sort((a, b) => naturalCompare(a.name, b.name) || naturalCompare(a.key, b.key)), [inclKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const setKey = analysed.map((f) => f.key).join("|");
  const setPixels = useMemo(() => analysed.map((f) => px[f.key]), [setKey, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // The pixels of the frames are read when the stitch opens and when a frame comes in.
  useEffect(() => {
    if (phase !== "stitch") return;
    let live = true;
    for (const f of frames) {
      if (px[f.key]) continue;
      void loadPixels(f.src).then((d) => { if (live && d) setPx((now) => ({ ...now, [f.key]: d })); });
    }
    return () => { live = false; };
  }, [phase, frames]); // eslint-disable-line react-hooks/exhaustive-deps

  // The analysis takes a few hundred milliseconds: the window shows «Склеиваю кадры…» first.
  useEffect(() => {
    setAnalysis(null);
    if (!ready) return undefined;
    const t = setTimeout(() => setAnalysis(analyseSeries(setPixels, axisPick ?? undefined)), 30);
    return () => clearTimeout(t);
  }, [ready, setPixels, axisPick]);

  const ok = analysis?.kind === "ok" ? analysis : null;
  const axis: ScrollAxis = ok?.axis ?? axisPick ?? "y";
  const area = areaPick ?? ok?.area ?? null;
  // The order the content gives, over the frames analysed; an area the author set is ordered again within it.
  const arrangement = useMemo(
    () => (ok ? (areaPick ? arrangeSeries(setPixels, areaPick, axis) : ok.order) : null),
    [ok, areaPick, axis, setPixels], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const placeOf = useMemo(() => {
    const m = new Map<string, FramePlace | null>();
    arrangement?.places.forEach((pl, i) => { if (analysed[i]) m.set(analysed[i].key, pl); });
    return m;
  }, [arrangement]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!arrangement || arrangement.places.length !== analysed.length) return;
    const tornHere = new Map(arrangement.torn.map((t) => [analysed[t.frame].key, { ref: analysed[t.ref]?.key, bands: t.bands }]));
    setTorn((now) => {
      const next = new Map(now);
      for (const f of analysed) { const t = tornHere.get(f.key); if (t) next.set(f.key, t); else next.delete(f.key); }
      return next;
    });
    const leave = [...tornHere.keys()].filter((k) => !offByHand.has(k) && !off.has(k));
    const offNow = leave.length ? new Set([...off, ...leave]) : off;
    if (leave.length) setOff(offNow);
    // A frame the stitch takes out now still goes to the place found for it; only the author's choices stay put.
    const keep = new Set([...pinned, ...off]);
    setFrames((now) => applyFoundOrder(now, arrangement.order.map((i) => analysed[i].key), keep) as SeriesFrame[]);
  }, [arrangement]); // eslint-disable-line react-hooks/exhaustive-deps
  const placesKey = incl.map((f) => { const pl = placeOf.get(f.key); return pl ? `${pl.run}:${pl.at}` : "-"; }).join(",");
  const seams = useMemo(
    () => (ok && area ? fitSeams(pixels, area, axis, incl.map((f) => placeOf.get(f.key) ?? null)) : []),
    [ok, area?.x, area?.y, area?.w, area?.h, axis, pixels, placesKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const len = area ? (axis === "y" ? area.h : area.w) : 0;
  const pairKey = (i: number) => `${incl[i]?.key}>${incl[i + 1]?.key}`;
  const shifts = seams.map((s, i) => manual[pairKey(i)] ?? s.shift);
  const shiftsKey = shifts.join(",");
  const tornIncl = new Set(incl.flatMap((f, i) => (torn.has(f.key) ? [i] : [])));
  const tornKey = [...tornIncl].join(",");
  const stitched = useMemo(
    () => (ok && area && seams.length === pixels.length - 1 ? stitchSeries(pixels, area, axis, shifts, tornIncl) : null),
    [ok, area?.x, area?.y, area?.w, area?.h, axis, shiftsKey, pixels, tornKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const unresolved = seams.flatMap((s, i) => (s.ambiguous && manual[pairKey(i)] === undefined ? [i] : []));
  // Frames are called by the numbers of their files when every file has one, else by the place in the list.
  const labels = frameLabels(frames.map((f) => f.name));
  const numbers = incl.map((f) => labels[frames.indexOf(f)]);
  const problems = stitched ? stitchProblems(numbers, stitched.gaps, unresolved, stitched.spots, !!seed) : null;
  const gapAfter = (i: number) => stitched?.gaps.find((g) => g.after === i);
  const panoName = name ?? seriesName(frames.map((f) => f.name));
  const seamSel = Math.min(sel, Math.max(0, seams.length - 1));

  // The panorama is drawn into the canvas of the column; its weight comes a moment later.
  useEffect(() => {
    setSize(undefined);
    if (!stitched || !canvas.current) return undefined;
    pixelsCanvas(stitched.pixels, canvas.current);
    const t = setTimeout(() => canvas.current?.toBlob((b) => { if (b) setSize(aboutSize(b.size)); }, "image/png"), 400);
    return () => clearTimeout(t);
  }, [stitched]);

  useEffect(() => {
    const el = view.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    setViewW(el.clientWidth);
    return () => ro.disconnect();
  }, [phase, ok]);

  const pw = stitched?.pixels.width ?? 1;
  const ph = stitched?.pixels.height ?? 1;
  const fitK = axis === "y" ? Math.min(1, Math.max(0.02, (viewW - 32) / pw)) : Math.min(1, 360 / ph);
  const k = zoom === "fit" ? fitK : zoom / 100;
  const zoomPct = Math.round(k * 100);

  // Once a series is stitched, or stitched anew after a frame is added, taken out or moved (card 18.8): the seam to
  // decide is selected, and the column shows the first gap, else that seam. Moving a seam afterwards keeps the view.
  const focused = useRef("");
  useEffect(() => {
    const key = `${inclKey}#${axis}`;
    if (!stitched || focused.current === key) return;
    focused.current = key;
    const at = problemSeam(stitched.gaps, unresolved);
    setSel(at);
    const el = view.current;
    const g = stitched.gaps[0];
    const pos = g ? g.from + g.length / 2 : unresolved.length ? stitched.seams[at] : undefined;
    if (!el || pos === undefined) return;
    const pad = 16;
    if (axis === "y") el.scrollTop = Math.max(0, pos * k + pad - el.clientHeight / 2);
    else el.scrollLeft = Math.max(0, pos * k + pad - el.clientWidth / 2);
  }, [stitched, inclKey, axis]); // eslint-disable-line react-hooks/exhaustive-deps

  const setShift = useCallback((i: number, v: number) => {
    const key = `${incl[i]?.key}>${incl[i + 1]?.key}`;
    const found = seams[i]?.found;
    const next = Math.max(1, Math.round(v));
    setManual((now) => {
      const out = { ...now };
      if (next === found && !seams[i]?.ambiguous) delete out[key];
      else out[key] = next;
      return out;
    });
  }, [inclKey, seams]); // eslint-disable-line react-hooks/exhaustive-deps

  const blocked = !stitched || !!problems?.blocked || creating;
  // Card 19.39: a stitch of a recording keeps two frames at least — their flags do not go off.
  const lastTwo = !!seed && incl.length <= 2;
  // A seed hands the edits back: a gap does not stop it, the series then makes no panorama (card 19.38).
  const done = () => {
    if (!seed || !ok) return;
    seed.onDone({ order: frames.map((f) => f.key), off: [...off], manual, pinned: [...pinned], area: areaPick });
  };
  const create = async () => {
    if (blocked || !stitched || !area || !p.onCreate) return;
    setCreating(true);
    const done = await p.onCreate({
      name: panoName.trim() || "Панорама",
      axis,
      area,
      panorama: stitched.pixels,
      ...(p.wantShot ? { sceneShot: sceneShot(pixels, area) } : {}),
    });
    if (!done) setCreating(false);
  };

  // Esc closes; ↑↓ move the selected seam by 1 px, with Shift by 10 px (card 18.7).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (picking) return;
      if (e.key === "Escape") { e.stopPropagation(); p.onClose(); return; }
      const t0 = e.target as HTMLElement | null;
      const inField = !!t0?.closest("input, textarea, select, [role='radiogroup'], [role='tablist']");
      // Card 19.39: Enter outside a field is «Готово»; Alt+↑↓ moves the frame after the selected seam.
      if (seed && e.key === "Enter" && !inField) { e.preventDefault(); done(); return; }
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && phase === "stitch" && !inField) {
        e.preventDefault();
        const key = selTorn ?? incl[seams.length ? seamSel + 1 : 0]?.key;
        const from = frames.findIndex((f) => f.key === key);
        const to = from + (e.key === "ArrowUp" ? -1 : 1);
        if (from < 0 || to < 0 || to >= frames.length) return;
        setPinned((now) => new Set(now).add(frames[from].key));
        setFrames((now) => moveInSeries(now, from, to));
        return;
      }
      if (phase !== "stitch" || !seams.length || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [role='radiogroup'], [role='tablist']")) return;
      e.preventDefault();
      setShift(seamSel, shifts[seamSel] + (e.key === "ArrowDown" ? 1 : -1) * (e.shiftKey ? 10 : 1));
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  const pickTitle = "Собрать панораму из скриншотов";
  const desc = p.element ? `Для элемента «${p.element}» на сцене «${p.sceneTitle}»` : `Новый элемент на сцене «${p.sceneTitle}»`;
  const inputs = (
    <>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
      <input ref={replaceInput} type="file" accept="image/*" hidden onChange={(e) => { void replaceFile(e.target.files); e.target.value = ""; }} />
      {picking && p.scenario && p.mediaUrl && (
        <PickDialog
          scenario={p.scenario}
          title="Скриншот из галереи"
          description="Изображение галереи станет кадром серии"
          action="Добавить в серию"
          actionIcon="plus"
          mediaUrl={p.mediaUrl}
          onPick={(id) => {
            const m = p.scenario?.media.find((x) => x.id === id);
            const url = p.mediaUrl;
            setPicking(false);
            if (m && url) {
              const add = { key: nextKey(), name: m.title, src: url(m.file), w: m.w, h: m.h };
              setFrames((now) => insertByName(now, [add]));
            }
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
  const refusedBanner = refused.length > 0 && (
    <Banner tone="error" size="sm" role="alert" title="Не прочитаны" description={refused.join(", ")} onClose={() => setRefused([])} />
  );

  if (phase === "pick") {
    const canStitch = frames.length >= 2 && sizes.odd.size === 0;
    return (
      <ModalDialog
        open
        onClose={p.onClose}
        closeOnEsc={false}
        size="l"
        icon={<Icon name="images" size={20} />}
        iconTone="info"
        title={pickTitle}
        description={desc}
        footer={(
          <>
            <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
            <span title={canStitch ? undefined : frames.length < 2 ? "Нужно хотя бы два скриншота" : "Уберите скриншоты другого размера"}>
              <Button variant="primary" leadingIcon={<Icon name="arrow-right" />} disabled={!canStitch} onClick={() => setPhase("stitch")}>Склеить</Button>
            </span>
          </>
        )}
      >
        <div className="ou-stack ou-stack--gap-4">
          <Text variant="body-s">Скриншоты одного экрана, снятые с прокруткой: каждый следующий — после прокрутки списка на часть, так, чтобы соседние кадры перекрывались. В сценарий попадёт только собранная панорама, сами скриншоты — нет</Text>
          <Banner tone="info" size="sm" role="note" description="Перед съёмкой уведите указатель со списка и отключите уведомления: что попало на кадр внутри списка, попадёт в панораму" />
          {refusedBanner}
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
            <Button variant="secondary" size="s" leadingIcon={<Icon name="upload" />} onClick={() => fileInput.current?.click()}>Добавить файлы</Button>
            <Button variant="ghost" size="s" leadingIcon={<Icon name="images" />} onClick={() => setPicking(true)}>Из галереи</Button>
            <span className="ou-grow" />
            <Text variant="caption" tone="muted">порядок найдёт склейка по содержимому · перетащите, чтобы задать свой</Text>
          </div>
          <div className="tb-simed-shotlist" role="list" aria-label="Скриншоты серии">
            {frames.length === 0 && <Text variant="body-s" tone="muted">Скриншотов пока нет</Text>}
            {frames.map((f, i) => (
              <div
                key={f.key}
                role="listitem"
                draggable
                className={dragFrom === i ? "is-dragging" : undefined}
                onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = "move"; }}
                onDragOver={(e) => { if (dragFrom !== null) e.preventDefault(); }}
                onDrop={(e) => { e.preventDefault(); if (dragFrom !== null) dropAt(i); }}
                onDragEnd={() => setDragFrom(null)}
              >
                <FileItem
                  name={f.name}
                  meta={sizes.odd.has(f.key) ? `${f.w} × ${f.h} — другой размер: серия ${sizes.w} × ${sizes.h}` : `${f.w} × ${f.h}`}
                  status={sizes.odd.has(f.key) ? "error" : "idle"}
                  kind="img"
                  thumb={<img className="tb-simed-thumb" src={f.src} alt="" draggable={false} />}
                  actions={[{ icon: <Icon name="x" size={14} />, ariaLabel: "Убрать из серии", onClick: () => removeFrame(f.key) }]}
                />
              </div>
            ))}
          </div>
          <div className="ou-lgrid ou-lgrid--gap-1" style={{ gridTemplateColumns: "auto minmax(0,1fr)", columnGap: "var(--ou-space-4)" }}>
            <Text variant="body-s" tone="muted">Скриншотов</Text>
            <Text variant="body-s">{String(frames.length)}</Text>
            <Text variant="body-s" tone="muted">Ось склейки</Text>
            <Text variant="body-s">определится по кадрам: по вертикали или по горизонтали</Text>
          </div>
        </div>
        {inputs}
      </ModalDialog>
    );
  }

  // The marks of the first frame: the area, the changing strips and the fixed bands, in percent of the screen.
  const first = incl[0];
  const sw = first?.w ?? 1;
  const sh = first?.h ?? 1;
  const box = (r: Rect): React.CSSProperties => ({
    position: "absolute", left: `${(r.x / sw) * 100}%`, top: `${(r.y / sh) * 100}%`, width: `${(r.w / sw) * 100}%`, height: `${(r.h / sh) * 100}%`,
  });
  const shown = areaDraft ?? area;
  const onAreaDown = (e: React.PointerEvent) => {
    if (!area || !shotImg.current) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const handle = ((e.target as HTMLElement).dataset.handle as FrameHandle | undefined) ?? null;
    areaDrag.current = { handle, from: [e.clientX, e.clientY], start: area };
  };
  const onAreaMove = (e: React.PointerEvent) => {
    const d = areaDrag.current;
    if (!d || !shotImg.current) return;
    const s = sw / shotImg.current.clientWidth;
    const dx = Math.round((e.clientX - d.from[0]) * s);
    const dy = Math.round((e.clientY - d.from[1]) * s);
    const src = { w: sw, h: sh };
    setAreaDraft(d.handle ? resizeFrame(d.start, d.handle, dx, dy, src) : moveFrame(d.start, dx, dy, src));
  };
  const onAreaUp = () => {
    if (!areaDrag.current) return;
    areaDrag.current = null;
    if (areaDraft) setAreaPick(areaDraft);
    setAreaDraft(null);
  };
  const commitArea = (b: Rect) => {
    const x = Math.max(0, Math.min(sw - 1, Math.round(b.x)));
    const y = Math.max(0, Math.min(sh - 1, Math.round(b.y)));
    setAreaPick({ x, y, w: Math.max(1, Math.min(sw - x, Math.round(b.w))), h: Math.max(1, Math.min(sh - y, Math.round(b.h))) });
  };

  // The seams on the column: a seam is dragged along the axis, the content after it follows the pointer.
  const along = (pos: number, size?: number): React.CSSProperties => (axis === "y"
    ? { left: 0, right: 0, top: pos * k, ...(size !== undefined ? { height: size * k } : {}) }
    : { top: 0, bottom: 0, left: pos * k, ...(size !== undefined ? { width: size * k } : {}) });
  const onSeamDown = (i: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSel(i);
    setSelTorn(null);
    seamDrag.current = { i, key: pairKey(i), start: shifts[i], from: axis === "y" ? e.clientY : e.clientX };
  };
  const onSeamMove = (e: React.PointerEvent) => {
    const d = seamDrag.current;
    if (!d) return;
    setShift(d.i, d.start + ((axis === "y" ? e.clientY : e.clientX) - d.from) / k);
  };
  const onSeamUp = () => { seamDrag.current = null; };

  const seam = seams[seamSel];
  const seamKey = pairKey(seamSel);
  const curShift = shifts[seamSel];
  const gapNow = seam ? curShift >= len : false;
  const matchNow = seam && !gapNow && pixels[seamSel] && pixels[seamSel + 1] && area ? matchAt(pixels[seamSel], pixels[seamSel + 1], area, axis, curShift) : 0;
  const choose = seam?.ambiguous;
  const chosen = manual[seamKey];
  const seamValue = byHand.has(seamKey) || (chosen !== undefined && !seam?.candidates.some((c) => c.shift === chosen)) ? "manual" : chosen !== undefined ? String(chosen) : "";
  const seamPanel = seam && (
    <FormField
      label={`Шов кадров ${numbers[seamSel]} и ${numbers[seamSel + 1]}`}
      hint={choose && seamValue === "" ? "Два сдвига совпадают почти одинаково (похожие строки или сжатие JPEG): выберите верный по панораме" : undefined}
      tone={choose && seamValue === "" ? "warning" : undefined}
    >
      <div className="ou-stack ou-stack--gap-1">
        {choose && (
          <SegmentedControl
            size="s"
            aria-label="Сдвиг шва"
            value={seamValue}
            items={[
              ...seam.candidates.map((c) => ({ value: String(c.shift), label: `${c.shift} px · ${pct(c.match)}` })),
              { value: "manual", label: "Вручную" },
            ]}
            onChange={(v) => {
              if (v === "manual") { setByHand((now) => new Set(now).add(seamKey)); setManual((now) => ({ ...now, [seamKey]: curShift })); return; }
              setByHand((now) => { const n = new Set(now); n.delete(seamKey); return n; });
              setManual((now) => ({ ...now, [seamKey]: Number(v) }));
            }}
          />
        )}
        {(!choose || seamValue === "manual") && (
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
            <NumberField value={curShift} label="Сдвиг шва" prefix="Сдвиг" positive width={130} onCommit={(v) => setShift(seamSel, v)} />
            <Text variant="body-s" tone="muted">px</Text>
            <span className="ou-grow" />
            <IconButton
              icon={<Icon name="rotate-ccw" size={14} />}
              aria-label="Вернуть найденный сдвиг"
              title="Вернуть найденный сдвиг"
              size="s"
              disabled={chosen === undefined}
              onClick={() => {
                setByHand((now) => { const n = new Set(now); n.delete(seamKey); return n; });
                setManual((now) => { const out = { ...now }; delete out[seamKey]; return out; });
              }}
            />
          </div>
        )}
        <Text variant="caption" tone="muted">
          {gapNow ? "кадры не перекрываются" : `перекрытие ${len - curShift} px · совпадение строк ${pct(matchNow)}`}
        </Text>
      </div>
    </FormField>
  );

  // Card 18.15: the words over the window and the panel of a torn frame.
  const tornOff = frames.filter((f) => torn.has(f.key) && off.has(f.key)).map((f) => f.name);
  const note = ok ? orderNote(incl.filter((f) => !pinned.has(f.key) && !torn.has(f.key)).map((f) => f.name), tornOff) : null;
  const tornSel = selTorn ? torn.get(selTorn) : undefined;
  const tornFrame = selTorn ? frames.find((f) => f.key === selTorn) : undefined;
  const tornPanel = tornSel && tornFrame && (
    <FormField label={`Кадр ${tornFrame.name.replace(/\.[^.]+$/, "")}`}>
      <div className="ou-stack ou-stack--gap-1">
        <Text variant="body-s">{tornNote(tornSel.bands, frames.find((f) => f.key === tornSel.ref)?.name, axis)}</Text>
        <Text variant="caption" tone="muted">
          {off.has(tornFrame.key) ? "Кадр не в склейке; отметка вернёт его, если он нужен" : "Кадр в склейке: он встал по своему месту, строки перекрытия взяты из соседнего кадра"}
        </Text>
      </div>
    </FormField>
  );

  const tags = ok && (
    <div className="ou-stack ou-stack--row ou-stack--gap-1 ou-stack--wrap">
      {ok.changing.length > 0 && area && ok.changing.map((r, i) => <Tag key={`c${i}`} tone="warning" size="s">{`${sideOf(r, area)} · меняется`}</Tag>)}
      {ok.fixed.length > 0 && area && ok.fixed.map((r, i) => <Tag key={`f${i}`} tone="info" size="s">{`${sideOf(r, area)} · закреплено`}</Tag>)}
      {ok.minor && <Tag tone="neutral" size="s">мелкие изменения вне списка</Tag>}
    </div>
  );

  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="xl"
      title="Склейка панорамы"
      description={seed ? seed.subtitle
        : `${incl.length} скриншотов · ${p.sceneTitle}${p.element ? ` · элемент «${p.element}»` : " · новый элемент"}`}
      footer={seed ? (
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="primary" leadingIcon={<Icon name="check" />} disabled={!ok} onClick={done}>Готово</Button>
        </>
      ) : (
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <span title={problems?.blocked ?? (analysis?.kind === "same" ? "Кадры не отличаются" : undefined)}>
            <Button variant="primary" leadingIcon={<Icon name="check" />} disabled={blocked} onClick={() => { void create(); }}>Создать элемент</Button>
          </span>
        </>
      )}
    >
      <div className="ou-stack ou-stack--gap-4">
        {refusedBanner}
        {analysis?.kind === "same" && <Banner tone="error" size="sm" role="alert" title="Кадры не отличаются: снимайте с прокруткой" description="Прокручиваемая область ищется по сдвигу строк между кадрами" />}
        {note && <Banner tone="info" size="sm" role="note" description={note} />}
        {problems && (
          <Banner
            tone={problems.tone}
            size="sm"
            role={problems.tone === "error" ? "alert" : "status"}
            title={problems.title}
            description={problems.description || undefined}
            actions={problems.tone === "error" && !seed
              ? [{ label: "Добавить файлы", onClick: () => fileInput.current?.click() }] : undefined}
          />
        )}
        <div className="tb-simed-stitch">
          <div className="ou-stack ou-stack--gap-2">
            <div className="ou-stack ou-stack--gap-1">
              <Text variant="body-s" weight="semibold">{`${seed ? "Кадры серии" : "Кадры"} · ${frames.length}`}</Text>
              <Text variant="caption" tone="muted">
                {seed ? "Перетащите или Alt+↑↓ · флажок — в склейке"
                  : "по положению в панораме · перетащите, чтобы изменить порядок"}
              </Text>
            </div>
            <div className="tb-simed-shotlist tb-simed-shotlist--tall" role="list" aria-label="Кадры серии">
              {frames.map((f, i) => {
                const j = incl.indexOf(f);
                const spot = stitched?.spots.find((s) => s.frame === j);
                const tornHere = torn.get(f.key);
                const before = j > 0 ? { shift: shifts[j - 1], gap: !!gapAfter(j - 1), ambiguous: unresolved.includes(j - 1) } : undefined;
                const selected = selTorn ? selTorn === f.key : j > 0 && seamSel === j - 1;
                return (
                  <div
                    key={f.key}
                    role="listitem"
                    draggable
                    className={`ou-file${j < 0 ? " tb-simed-file--off" : ""}${selected ? " is-selected" : ""}${dragFrom === i ? " is-dragging" : ""}`}
                    onClick={() => { if (tornHere) { setSelTorn(f.key); return; } setSelTorn(null); if (j > 0) setSel(j - 1); }}
                    onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = "move"; }}
                    onDragOver={(e) => { if (dragFrom !== null) e.preventDefault(); }}
                    onDrop={(e) => { e.preventDefault(); dropAt(i); }}
                    onDragEnd={() => setDragFrom(null)}
                  >
                    <div className="ou-file__thumb ou-file__thumb--img"><img className="tb-simed-thumb" src={f.src} alt="" draggable={false} /></div>
                    <div className="ou-file__main">
                      <div className="ou-file__name">{f.name}</div>
                      <div className="ou-file__meta">{tornHere && j < 0 ? `${f.w} × ${f.h}` : frameMeta(f, before, j === 0)}</div>
                      {spot && <Tag tone="warning" size="s">{`пятно ${spot.rect.w} × ${spot.rect.h} px`}</Tag>}
                      {tornHere && <Tag tone="warning" size="s">снят посреди перерисовки</Tag>}
                    </div>
                    <div className="ou-file__actions">
                      {spot && (
                        <IconButton
                          icon={<Icon name="replace" size={14} />}
                          aria-label="Переснять: заменить файл кадра"
                          title="Переснять: заменить файл кадра"
                          size="xs"
                          onClick={(e) => { e.stopPropagation(); replaceKey.current = f.key; replaceInput.current?.click(); }}
                        />
                      )}
                      <Checkbox
                        size="s"
                        aria-label={`${f.name} в склейке`}
                        title={lastTwo && j >= 0 ? "В склейке нужен хотя бы второй кадр" : "В склейке"}
                        disabled={lastTwo && j >= 0}
                        checked={j >= 0}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const on = e.target.checked;
                          setOffByHand((now) => new Set(now).add(f.key));
                          setOff((now) => { const n = new Set(now); if (on) n.delete(f.key); else n.add(f.key); return n; });
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="ou-stack ou-stack--gap-2">
            <div ref={view} className="tb-simed-panoview tb-simed-panoview--dialog">
              {!analysis && <Text variant="body-s" tone="muted">Склеиваю кадры…</Text>}
              {stitched && (
                <div
                  className="tb-simed-pano"
                  style={{ width: pw * k, height: ph * k }}
                  onPointerMove={onSeamMove}
                  onPointerUp={onSeamUp}
                >
                  <canvas ref={canvas} className="tb-simed-pano__img" aria-label={`Панорама ${pw} × ${ph}`} />
                  {stitched.gaps.map((g) => (
                    <div key={`g${g.after}`} className="tb-simed-pano__gap" style={along(g.from, g.length)} title={`Нет кадра: ${g.length} px списка не сняты`} />
                  ))}
                  {stitched.spots.map((s, i) => (
                    <div
                      key={`s${i}`}
                      className="tb-simed-pano__spot"
                      style={{ left: s.rect.x * k, top: s.rect.y * k, width: s.rect.w * k, height: s.rect.h * k }}
                      title={`Кадр ${numbers[s.frame]}: пятно ${s.rect.w} × ${s.rect.h} px не совпадает с соседним кадром`}
                    >
                      <span><Tag tone="warning" size="s">{`кадр ${numbers[s.frame]} · пятно`}</Tag></span>
                    </div>
                  ))}
                  {stitched.seams.map((pos, i) => {
                    const gap = gapAfter(i);
                    const tone = gap ? " is-error" : unresolved.includes(i) ? " is-warning" : "";
                    return (
                      <div
                        key={`m${i}`}
                        className={`tb-simed-pano__seam${axis === "x" ? " tb-simed-pano__seam--x" : ""}${tone}${seamSel === i ? " is-selected" : ""}`}
                        style={along(pos)}
                        onPointerDown={onSeamDown(i)}
                        title="Тяните шов мышью; ↑↓ — на 1 px, с Shift — на 10 px"
                      >
                        <span><Tag tone={gap ? "error" : unresolved.includes(i) ? "warning" : "neutral"} size="s">{seamLabel(numbers[i + 1], shifts[i], gap)}</Tag></span>
                        {seamSel === i && <i className="tb-simed-pano__grip" aria-hidden="true" />}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
              {/* A narrow column drops the select of the presets (as in the sketch): the scale is in the hints of the buttons. */}
              <IconButton icon={<Icon name="minus" size={16} />} aria-label={`Уменьшить · ${zoomPct} %`} title={`Уменьшить · ${zoomPct} %`} size="s" onClick={() => setZoom(fragmentZoomStep(zoomPct, -1))} />
              <IconButton icon={<Icon name="plus" size={16} />} aria-label={`Увеличить · ${zoomPct} %`} title={`Увеличить · ${zoomPct} %`} size="s" onClick={() => setZoom(fragmentZoomStep(zoomPct, 1))} />
              <IconButton icon={<Icon name="maximize" size={16} />} aria-label="Вписать в окно" title="Вписать в окно" size="s" onClick={() => setZoom("fit")} />
              <span className="ou-grow" />
              <Text variant="caption" tone="muted">швы тянут мышью</Text>
            </div>
            {stitched && (
              <Text variant="body-s" weight="semibold">
                {seed ? seedLine(pw, ph, seams.length, stitched.gaps.length, stitched.spots.length)
                  : (unbuiltLine(numbers, stitched.gaps) ?? resultLine(pw, ph, axis, size))}
              </Text>
            )}
          </div>
          <div className="ou-stack ou-stack--gap-4">
            {seed && area && (
              <FormField label="Прокручиваемая область" hint="Та же, что в окне импорта: правка здесь видна и там">
                <FrameFields box={area} onCommit={commitArea} />
              </FormField>
            )}
            {!seed && (
            <FormField label="Имя панорамы">
              <Input fullWidth value={panoName} aria-label="Имя панорамы" onChange={(e) => setName(e.target.value)} />
            </FormField>
            )}
            {!seed && (
            <FormField label="Ось" hint="Найдена по кадрам; по двум осям сразу склейки нет">
              <SegmentedControl<ScrollAxis>
                size="s"
                stretch
                aria-label="Ось склейки"
                value={axis}
                items={[{ value: "y", label: "По вертикали" }, { value: "x", label: "По горизонтали" }]}
                onChange={(v) => { if (v === axis) return; setAxisPick(v); setAreaPick(null); setManual({}); setByHand(new Set()); setSel(0); }}
              />
            </FormField>
            )}
            {!seed && area && first && (
              <FormField label="Прокручиваемая область" hint="Найдена по сдвигу строк, станет рамкой элемента. Что меняется, но не прокручивается, закреплённое и мелкие изменения вне списка в склейку не входят">
                <div className="ou-stack ou-stack--gap-2">
                  <FrameFields box={area} onCommit={commitArea} />
                  <div className="tb-simed-stitchshot" onPointerMove={onAreaMove} onPointerUp={onAreaUp}>
                    <img ref={shotImg} src={first.src} alt="Первый кадр" draggable={false} />
                    {ok?.changing.map((r, i) => <div key={`c${i}`} className="tb-simed-stitch__cut" style={box(r)} title="Меняется от кадра к кадру — в склейку не входит" />)}
                    {ok?.fixed.map((r, i) => <div key={`f${i}`} className="tb-simed-stitch__fixed" style={box(r)} title="Не меняется — закреплено, в склейку не входит" />)}
                    {shown && (
                      <div className="tb-simed-stitch__area" style={box(shown)} onPointerDown={onAreaDown} title="Прокручиваемая область: тяните её или маркеры">
                        {HANDLES.map((h) => (
                          <span key={h.h} className={`tb-simed-frag__handle tb-simed-frag__handle--${h.h}`} data-handle={h.h} style={{ left: `${h.x}%`, top: `${h.y}%` }} />
                        ))}
                      </div>
                    )}
                  </div>
                  {tags}
                </div>
              </FormField>
            )}
            {tornPanel ?? seamPanel}
          </div>
        </div>
      </div>
      {inputs}
    </ModalDialog>
  );
}
