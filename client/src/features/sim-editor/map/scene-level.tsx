/**
 * @module features/sim-editor/map/scene-level
 * @description The second level of the map: the milestones of a route inside one scene (stage Э8, PLAN_sim_e8_map.md,
 * task 4; cards 10.14 – 10.17; decisions 85, 98, Э8-7, owner 2026-12-22).
 *
 * The scene is drawn as it is, read only: no drawing tools — «Редактировать сцену» leads to the canvas (decision 85).
 * Over it stand the zones and the field places as targets, the circle of the entry left of the frame and of the exit
 * right of it, the flags of the route's milestones and the arrows between them.
 *
 * A click on a zone, a field place or the entry circle puts a milestone of the route there, a click on it again takes
 * it away (card 10.14); a click on a flag selects the milestone (card 10.17); dragging from a flag, or from the entry
 * circle, to another flag or to the exit circle draws an order arrow (cards 10.15, 10.16). Without a route chosen
 * nothing is put: the line of the mode says to pick one in the tree. Esc and «Карта» in the crumbs lead back to the map;
 * with a milestone selected Esc first goes back to the milestones of the scene (finding 7 of the Э8 acceptance).
 *
 * Under the crumbs stands the legend of the marks; the field places are drawn as the fields of the canvas, the zones
 * dashed and faded. «Редактировать сцену» and the route shown stand on the toolbar of the window (finding 7). A zone of an
 * element hidden on entering the scene stays a target — a reaction shows it to the participant — but is dotted, with a
 * tip naming the element (discrepancy 7 of the Э8 plan). A field place under a dialog drawn after its form is not a
 * target, as on the canvas (card 5.4), unless a milestone of a route drawn stands on it already.
 *
 * Without a route selected the level shows the milestones and order arrows of every route the layers of the map show,
 * each in its colour; flags of several routes on one target stand side by side (card 10.23). A click on a zone, a field
 * place or the entry then asks the window which route the milestone is for; arrows are drawn with a route selected.
 *
 * The level opens fitted and scales like the canvas (decision К9, {@link useLevelZoom}).
 *
 * A scrolling element (step 10, card 18.14) is drawn as on the canvas: its frame over the panorama with the player's bar.
 * The wheel over the frame and the bar scroll the panorama — a view of the level, not data; a zone inside is a target
 * only by the part the frame shows, and a milestone selected elsewhere scrolls its frame to it. The caption under the
 * level gives the position of every frame with «В начало панорамы» and the milestones the frame hides now («вех за
 * краем рамки: N»); the panorama laid whole (card 18.5) stays a mode of the scene canvas.
 */
import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import { Breadcrumbs, IconButton, Text } from "@skillum/ui-kit";
import type { EventRef, Milestone, Route, Scenario, Variant } from "@shared/sim/contract";
import { boundsOf } from "@shared/sim/geometry";
import { sameOn } from "@shared/sim/routes";
import { milestoneTitle } from "../document/route-edit";
import type { Selection } from "../document/selection";
import { sceneSize } from "../canvas/scene-canvas";
import { ScrollFrame } from "../canvas/scroll-frame";
import { placeStacking } from "../canvas/field-stack";
import { positionText, revealIn, scrollBy, scrollersOf, scrollView, seenInFrame, stageScene, type ScrollView } from "../canvas/scroll-stage";
import { hiddenMilestones } from "./milestone-scroll";
import { frameLength } from "@shared/sim/scroll";
import { Icon } from "../window/icons";
import type { MapViewHandle } from "./map-view";
import { useLevelZoom } from "./level-zoom";
import { inTestRun } from "../keymap";

/** The level selects nothing on the canvas: a hidden element counts as hidden when a place is checked for cover. */
const nothingSelected = () => false;

/** Props of {@link SceneLevel}. */
export interface SceneLevelProps {
  scenario: Scenario;
  device: Variant;
  scene: string;
  /** The route the milestones are put to; `null` — none chosen. */
  route: Route | null;
  color: string;
  /** Without a route chosen: the routes the layers show, with their colours (card 10.23). */
  others?: { route: Route; color: string }[];
  /** Without a route chosen, a click on a target: the window asks which route the milestone is for (card 10.23). */
  onAsk?: (on: EventRef, title: string, at: { x: number; y: number }) => void;
  selection: Selection | null;
  onSelect: (sel: Selection) => void;
  /** A click on a zone, a field place or the entry: put or take a milestone. */
  onToggle: (on: EventRef) => void;
  /** An order arrow drawn from a milestone (or `in:<scene>`) to a milestone (or `out:<scene>`). */
  onLink: (from: string, to: string) => void;
  /** «Карта» in the crumbs and Esc. */
  onBack: () => void;
  /** The handle the window zooms the level with: the commands of the scale (decision К9). */
  handle?: Ref<MapViewHandle>;
  /** Told the scale of the level, for the toolbar. */
  onScale?: (k: number) => void;
}

/** A target of the scene a milestone can stand on, with its box in scene pixels. */
interface Target {
  key: string;
  on: EventRef;
  title: string;
  box: { x: number; y: number; w: number; h: number };
  round: boolean;
  /** A field place: drawn as the fields of the canvas. */
  field?: boolean;
  /** The element hidden on entering the scene that the zone belongs to: the zone appears by a reaction. */
  hiddenBy?: string;
}

/** How far a pointer moves before a press on a flag becomes a drag. */
const DRAG_PX = 4;

/**
 * The second level.
 *
 * @param p - The scene, the route and the ways out.
 * @returns The view.
 */
export function SceneLevel(p: SceneLevelProps) {
  const { scenario, device } = p;
  const sc = device.scenes.find((x) => x.id === p.scene);
  const size = sceneSize(scenario, device.id);
  const box = useRef<HTMLDivElement>(null);
  // Room for the entry and exit circles beside the frame.
  const SIDE = 56;
  const fitOf = useCallback((w: number, h: number) => Math.max(0.1, Math.min((w - SIDE * 2 - 16) / size.w, (h - 16) / size.h)), [size.w, size.h]);
  const { k, zoomed } = useLevelZoom(box, fitOf, [size.w, size.h], p.handle, p.onScale);

  const [drag, setDrag] = useState<{ from: string; x: number; y: number; sx: number; sy: number; moved: boolean } | null>(null);
  // The scroll positions of the frames of the scene: a view of the level (card 18.14).
  const [sv, setSv] = useState<ScrollView>({});
  const frameEl = useRef<HTMLDivElement>(null);
  const scrollers = sc ? scrollersOf(scenario, sc, sv) : new Map();
  const wheelCtx = useRef({ scrollers, k: 1, scene: p.scene });
  // A milestone selected elsewhere on a zone inside a panorama scrolls its frame to it.
  const selKey = p.selection?.kind === "milestone" ? `${p.selection.route}/${p.selection.milestone}` : "";
  useEffect(() => {
    const s = p.selection;
    if (s?.kind !== "milestone" || !sc) return;
    const m = device.routes?.find((r) => r.id === s.route)?.milestones.find((x) => x.id === s.milestone);
    const zid = m && m.on !== "enter" && "zone" in m.on ? m.on.zone : undefined;
    const z = zid ? sc.zones?.find((x) => x.id === zid) : undefined;
    if (z?.in === undefined) return;
    setSv((v) => {
      const host = scrollersOf(scenario, sc, v).get(z.in!);
      return host ? revealIn(v, sc.id, z, host) : v;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey]);
  // The wheel over a frame scrolls its panorama, not the level.
  useEffect(() => {
    const el = frameEl.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      const w = wheelCtx.current;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / w.k;
      const y = (e.clientY - r.top) / w.k;
      for (const host of [...w.scrollers.values()].reverse()) {
        const f = host.el;
        if (f.hidden || host.max <= 0 || x < f.x || y < f.y || x >= f.x + f.w || y >= f.y + f.h) continue;
        const raw = f.scroll === "y" ? (e.shiftKey ? 0 : e.deltaY) : e.shiftKey ? e.deltaY || e.deltaX : e.deltaX;
        if (!raw) return;
        e.preventDefault();
        e.stopPropagation();
        const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? frameLength(f) : 1;
        setSv((v) => scrollBy(v, w.scene, host, raw * unit));
        return;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [sc]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Under a test run Esc is the player's (card 11.2; stage К2, task 12).
      if (e.key !== "Escape" || document.querySelector(".ou-modal-root") || inTestRun()) return;
      e.preventDefault();
      e.stopPropagation();
      const s = p.selection;
      if (drag) setDrag(null);
      // A selected milestone of the route: back to the milestones of the scene, the map is one more Esc.
      else if (s?.kind === "milestone" && p.route && s.route === p.route.id) p.onSelect({ kind: "route", device: p.device.id, route: p.route.id });
      else p.onBack();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drag, p]);

  if (!sc) return null;
  // A zone inside a panorama stands where its frame shows it, and is a target only by the part the frame shows.
  const staged = stageScene(sc, scrollers);
  const visibleBox = (z: NonNullable<typeof sc.zones>[number]) => {
    const b = boundsOf(z);
    const host = z.in !== undefined ? scrollers.get(z.in) : undefined;
    if (!host) return b;
    const f = host.el;
    const x0 = Math.max(b.x, f.x);
    const y0 = Math.max(b.y, f.y);
    return { x: x0, y: y0, w: Math.min(b.x + b.w, f.x + f.w) - x0, h: Math.min(b.y + b.h, f.y + f.h) - y0 };
  };
  // The routes drawn: the chosen one, else every route the layers show (card 10.23).
  const layers = p.route ? [{ route: p.route, color: p.color }] : p.others ?? [];
  const multi = !p.route && layers.length > 0;
  const placed = layers.map((l) => ({ ...l, mine: l.route.milestones.filter((m) => m.scene === p.scene) }));
  // A field place under a dialog drawn after its form is out of the participant's sight (card 5.4): the level does not
  // offer it, unless a milestone of a route drawn stands on it already — that one stays in sight.
  const marked = new Set(placed.flatMap((l) => l.mine).flatMap((m) => (m.on !== "enter" && "field" in m.on ? [m.on.field] : [])));
  const targets: Target[] = [
    ...(staged.zones ?? []).filter((z) => !z.hidden && z.copyText === undefined)
      .filter((z) => z.in === undefined || !scrollers.has(z.in) || seenInFrame(z, scrollers.get(z.in)!)).map((z) => ({
        key: `zone:${z.id}`, on: { zone: z.id } as EventRef, title: z.title ?? z.id, box: visibleBox(z), round: z.shape === "ellipse",
        hiddenBy: (z.in ?? z.element) !== undefined && sc.elements?.find((el) => el.id === (z.in ?? z.element))?.hidden ? z.in ?? z.element : undefined,
      })),
    ...(sc.fields ?? []).filter((f) => !f.hidden && f.x !== undefined && f.y !== undefined && f.w !== undefined && f.h !== undefined)
      .filter((f) => !placeStacking(scenario, sc, f, nothingSelected).covered || marked.has(f.field)).map((f) => ({
      key: `field:${f.field}`, on: { field: f.field } as EventRef, title: scenario.fields?.find((x) => x.id === f.field)?.title ?? f.field,
      box: { x: f.x!, y: f.y!, w: f.w!, h: f.h! }, round: false, field: true,
    })),
  ];
  const mine = placed[0] && p.route ? placed[0].mine : [];
  const all = placed.flatMap((l, li) => l.mine.map((m) => ({ m, li })));
  // The milestones of the routes drawn that a frame hides at its position now (card 18.14).
  const hidden = hiddenMilestones(staged.zones ?? [], scrollers, placed.flatMap((l) => l.mine));
  // The overlay works in pixels of the frame on screen: flags and circles keep their size at any scale.
  wheelCtx.current = { scrollers, k, scene: sc.id };
  const fw = size.w * k;
  const fh = size.h * k;
  const entryY = fh / 2;
  const FLAG = 22;
  const CIRCLE = 28;
  const inX = -SIDE / 2;
  const outX = fw + SIDE / 2;
  /**
   * Where the flag of a milestone stands: the top right corner of its target, or on the entry circle; flags of several
   * milestones on one target (entry milestones of a route, milestones of several routes) stand side by side.
   */
  const flagAt = (m: Milestone, li: number): { x: number; y: number } | null => {
    const twins = all.filter((x) => (m.on === "enter" ? x.m.on === "enter" : x.m.on !== "enter" && sameOn(x.m.on, m.on)));
    const i = twins.findIndex((x) => x.m === m && x.li === li);
    const shift = (i - (twins.length - 1) / 2) * FLAG * 1.1;
    if (m.on === "enter") return { x: inX + shift, y: entryY };
    const t = targets.find((x) => sameOn(x.on, m.on));
    return t ? { x: (t.box.x + t.box.w) * k + shift, y: t.box.y * k } : null;
  };
  const endAt = (id: string, li = 0): { x: number; y: number } | null => {
    if (id === `in:${p.scene}`) return { x: inX, y: entryY };
    if (id === `out:${p.scene}`) return { x: outX, y: entryY };
    const m = placed[li]?.mine.find((x) => x.id === id);
    return m ? flagAt(m, li) : null;
  };
  const sel = p.selection;
  const selMs = sel?.kind === "milestone" && p.route && sel.route === p.route.id ? sel.milestone : null;
  const hasOn = (on: EventRef) => all.some(({ m }) => sameOn(m.on, on));
  const enterOn = all.some(({ m }) => m.on === "enter");
  const entries = mine.filter((m) => m.on === "enter").length;

  const toScene = (cx: number, cy: number) => {
    const r = box.current!.querySelector<HTMLElement>(".tb-simed-level__frame")!.getBoundingClientRect();
    return { x: cx - r.left, y: cy - r.top };
  };
  const startDrag = (from: string) => (e: React.PointerEvent) => {
    if (e.button !== 0 || !p.route) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const at = toScene(e.clientX, e.clientY);
    setDrag({ from, x: at.x, y: at.y, sx: e.clientX, sy: e.clientY, moved: false });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag) return;
    const at = toScene(e.clientX, e.clientY);
    const moved = drag.moved || Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > DRAG_PX;
    setDrag({ ...drag, x: at.x, y: at.y, moved });
  };
  const endDrag = (click: () => void) => (e: React.PointerEvent) => {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (!d.moved) { click(); return; }
    const under = document.elementFromPoint?.(e.clientX, e.clientY)?.closest<HTMLElement>("[data-end]");
    const to = under?.dataset.end;
    if (to && to !== d.from) p.onLink(d.from, to);
  };

  const links = placed.flatMap((pl, li) => (pl.route.links ?? []).map((l) => ({ l, li, color: pl.color, a: endAt(l.from, li), b: endAt(l.to, li) })))
    .filter((x) => x.a && x.b);
  const title = sc.title ?? sc.id;
  const hint = p.route
    ? `Вехи маршрута «${p.route.title}»: клик по зоне, полю или входу — поставить или убрать веху · тяните от флажка к другому или к выходу — порядок · Esc — к карте`
    : multi
      ? "Вехи всех показанных маршрутов: клик по зоне, полю или входу — сначала выбрать маршрут · стрелки порядка — у маршрута, выделенного в дереве · Esc — к карте"
      : (p.device.routes ?? []).length
        ? "Маршруты скрыты слоями карты: включите их на панели инструментов или выберите маршрут в дереве · Esc — к карте"
        : "Выберите маршрут в дереве, чтобы ставить вехи · Esc — к карте";
  /** A click on a target: put or take a milestone of the chosen route, or ask which route (card 10.23). */
  const hit = (on: EventRef, name: string, e: { clientX: number; clientY: number }) => {
    if (p.route) p.onToggle(on);
    else if (multi) p.onAsk?.(on, name, { x: e.clientX, y: e.clientY });
  };

  return (
    <div className="tb-simed-level">
      <Breadcrumbs items={[{ label: "Карта", onClick: (e) => { e.preventDefault(); p.onBack(); } }, { label: title }]} />
      <div className="tb-simed-scenelegend" aria-label="Легенда">
        {layers.map((l) => (
          <span key={l.route.id} className="tb-simed-scenelegend__item">
            <span className="tb-simed-scenelegend__line" style={{ borderTopColor: l.color }} />
            {l.route.title}
          </span>
        ))}
        <span className="tb-simed-scenelegend__item"><span className="tb-simed-scenelegend__disc"><Icon name="flag" size={10} /></span>веха</span>
        <span className="tb-simed-scenelegend__item"><span className="tb-simed-scenelegend__ring" />вход в сцену</span>
        <span className="tb-simed-scenelegend__item"><span className="tb-simed-scenelegend__dot" />выход из сцены</span>
        <span className="tb-simed-scenelegend__item"><Icon name="arrow-right" size={14} />следующая веха</span>
        {targets.some((t) => t.hiddenBy) && (
          <span className="tb-simed-scenelegend__item"><span className="tb-simed-scenelegend__later" />зона скрытого элемента</span>
        )}
      </div>
      <Text variant="body-s" tone="muted">{hint}</Text>
      <div ref={box} className={`tb-simed-level__stage${p.route || multi ? "" : " is-idle"}${zoomed ? " is-zoomed" : ""}`} style={{ ["--tb-route" as string]: p.route ? p.color : "var(--ou-accent-default)" }}>
        <div
          ref={frameEl}
          className="tb-simed-level__frame"
          style={{ width: fw, height: fh, marginLeft: SIDE, marginRight: SIDE }}
          onPointerMove={moveDrag}
        >
          <div style={{ position: "absolute", inset: 0, width: size.w, height: size.h, transform: `scale(${k})`, transformOrigin: "0 0" }}>
            {(sc.elements ?? []).filter((el) => !el.hidden).map((el) => {
              const host = scrollers.get(el.id);
              if (host) {
                return (
                  <ScrollFrame
                    key={el.id}
                    host={host}
                    scale={1}
                    boxStyle={(b) => ({ position: "absolute", left: b.x, top: b.y, width: b.w, height: b.h })}
                    onScroll={(pos) => setSv((v) => scrollView(v, sc.id, host, pos))}
                  />
                );
              }
              const media = scenario.media.find((m) => m.id === el.media);
              if (!media) return null;
              return <img key={el.id} src={media.file} alt="" draggable={false} style={{ position: "absolute", left: el.x, top: el.y, width: el.w ?? media.w, height: el.h ?? media.h }} />;
            })}
            {targets.map((t) => (
              <button
                key={t.key}
                type="button"
                className={`tb-simed-level__target${t.field ? " tb-simed-level__target--field" : ""}${t.hiddenBy ? " tb-simed-level__target--later" : ""}${hasOn(t.on) ? " is-on" : ""}`}
                style={{ left: t.box.x, top: t.box.y, width: t.box.w, height: t.box.h, borderRadius: t.round ? "50%" : undefined, borderWidth: 2 / k }}
                title={`${t.title}${t.hiddenBy ? `. Появляется по реакции: элемент «${t.hiddenBy}» скрыт при входе на сцену` : ""}${multi ? " — клик: выбрать маршрут вехи" : hasOn(t.on) ? " — веха маршрута, клик убирает" : ""}`}
                aria-label={t.title}
                aria-pressed={hasOn(t.on)}
                disabled={!p.route && !multi}
                onClick={(e) => hit(t.on, t.title, e)}
              />
            ))}
          </div>
          <div className="tb-simed-level__overlay">
            <svg className="tb-simed-level__links" viewBox={`${-SIDE} 0 ${fw + SIDE * 2} ${fh}`} style={{ left: -SIDE, width: fw + SIDE * 2, height: fh }} aria-hidden="true">
              <defs>
                {layers.map((l, li) => (
                  <marker key={l.route.id} id={`tb-level-arrow-${li}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                    <path d="M0,0 L10,5 L0,10 z" fill={l.color} />
                  </marker>
                ))}
              </defs>
              {links.map(({ l, li, color, a, b }) => (
                <line key={`${li}:${l.from}>${l.to}`} x1={a!.x} y1={a!.y} x2={b!.x} y2={b!.y} stroke={color} strokeWidth={3} markerEnd={`url(#tb-level-arrow-${li})`} />
              ))}
              {drag?.moved && (() => {
                const a = endAt(drag.from);
                return a ? <line x1={a.x} y1={a.y} x2={drag.x} y2={drag.y} stroke={p.color} strokeWidth={3} strokeDasharray="8 6" /> : null;
              })()}
            </svg>
            <span
              className={`tb-simed-level__circle${enterOn ? " is-on" : ""}`}
              data-end={`in:${p.scene}`}
              style={{ left: inX - CIRCLE / 2, top: entryY - CIRCLE / 2, width: CIRCLE, height: CIRCLE }}
              title={multi
                ? "Вход на сцену: клик — выбрать маршрут, чтобы поставить или убрать его веху входа"
                : entries > 1
                ? `Вход на сцену — вех входа ${entries}: каждую убирают через её флажок; тяните к вехе, которая должна идти первой`
                : enterOn ? "Вход на сцену — веха маршрута, клик убирает; тяните к вехе, которая должна идти первой" : "Вход на сцену: клик — сделать вехой; тяните к вехе, которая должна идти первой"}
              role="button"
              aria-label="Вход на сцену"
              onPointerDown={startDrag(`in:${p.scene}`)}
              onPointerUp={(e) => { if (p.route) endDrag(() => p.onToggle("enter"))(e); else hit("enter", "Вход на сцену", e); }}
            />
            <span
              className="tb-simed-level__circle is-exit"
              data-end={`out:${p.scene}`}
              style={{ left: outX - CIRCLE / 2, top: entryY - CIRCLE / 2, width: CIRCLE, height: CIRCLE }}
              title="Выход из сцены: отпустите стрелку здесь — после этой вехи сцена закончена"
              aria-label="Выход из сцены"
            />
            {all.map(({ m, li }) => {
              const at = flagAt(m, li);
              if (!at) return null;
              const { route, color } = placed[li];
              const name = milestoneTitle(scenario, device, m);
              return (
                <span
                  key={`${route.id}/${m.id}`}
                  data-end={p.route ? m.id : undefined}
                  className={`tb-simed-level__flag${selMs === m.id ? " is-selected" : ""}`}
                  style={{ left: at.x - FLAG / 2, top: at.y - FLAG / 2, width: FLAG, height: FLAG, ["--tb-route" as string]: color }}
                  title={multi ? `Веха маршрута «${route.title}»: ${name}. Клик — свойства` : `Веха: ${name}. Клик — свойства, тяните — порядок`}
                  role="button"
                  aria-label={multi ? `Веха «${name}» маршрута «${route.title}»` : `Веха «${name}»`}
                  onPointerDown={p.route ? startDrag(m.id) : undefined}
                  onPointerUp={p.route
                    ? endDrag(() => p.onSelect({ kind: "milestone", device: device.id, route: route.id, milestone: m.id }))
                    : () => p.onSelect({ kind: "milestone", device: device.id, route: route.id, milestone: m.id })}
                >
                  <Icon name="flag" size={13} />
                </span>
              );
            })}
          </div>
        </div>
      </div>
      <div className="ou-stack ou-stack--row ou-stack--wrap ou-stack--ai-center ou-stack--gap-3">
        <Text variant="caption" tone="muted">{multi ? `${title} · вех маршрутов на сцене: ${all.length}` : `${title} · вех маршрута на сцене: ${mine.length}`}</Text>
        {[...scrollers.values()].filter((h) => h.max > 0).map((h) => {
          const y = h.el.scroll === "y";
          const out = hidden.get(h.el.id);
          return (
            <span key={h.el.id} className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
              <Icon name={y ? "arrow-down-up" : "arrow-left-right"} size={14} />
              <Text variant="caption" tone="muted">{`Прокрутка «${h.el.id}»: ${positionText(h)}${out ? ` · вех за краем рамки: ${out}` : ""}`}</Text>
              <IconButton
                icon={<Icon name={y ? "arrow-up-to-line" : "arrow-left-to-line"} size={14} />}
                aria-label="В начало панорамы"
                title="В начало панорамы"
                size="xs"
                disabled={h.pos === 0}
                onClick={() => setSv((v) => scrollView(v, sc.id, h, 0))}
              />
            </span>
          );
        })}
      </div>
    </div>
  );
}
