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
 * tip naming the element (discrepancy 7 of the Э8 plan).
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Breadcrumbs, Text } from "@skillum/ui-kit";
import type { EventRef, Milestone, Route, Scenario, Variant } from "@shared/sim/contract";
import { boundsOf } from "@shared/sim/geometry";
import { sameOn } from "@shared/sim/routes";
import { milestoneTitle } from "../document/route-edit";
import type { Selection } from "../document/selection";
import { sceneSize } from "../canvas/scene-canvas";
import { Icon } from "../window/icons";

/** Props of {@link SceneLevel}. */
export interface SceneLevelProps {
  scenario: Scenario;
  device: Variant;
  scene: string;
  /** The route the milestones are put to; `null` — none chosen. */
  route: Route | null;
  color: string;
  selection: Selection | null;
  onSelect: (sel: Selection) => void;
  /** A click on a zone, a field place or the entry: put or take a milestone. */
  onToggle: (on: EventRef) => void;
  /** An order arrow drawn from a milestone (or `in:<scene>`) to a milestone (or `out:<scene>`). */
  onLink: (from: string, to: string) => void;
  /** «Карта» in the crumbs and Esc. */
  onBack: () => void;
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
  const [k, setK] = useState(0.5);
  // Room for the entry and exit circles beside the frame.
  const SIDE = 56;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => setK(Math.max(0.1, Math.min((el.clientWidth - SIDE * 2 - 16) / size.w, (el.clientHeight - 16) / size.h)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [size.w, size.h]);

  const [drag, setDrag] = useState<{ from: string; x: number; y: number; sx: number; sy: number; moved: boolean } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".ou-modal-root")) return;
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
  const targets: Target[] = [
    ...(sc.zones ?? []).filter((z) => !z.hidden && z.copyText === undefined).map((z) => ({
      key: `zone:${z.id}`, on: { zone: z.id } as EventRef, title: z.title ?? z.id, box: boundsOf(z), round: z.shape === "ellipse",
      hiddenBy: z.element !== undefined && sc.elements?.find((el) => el.id === z.element)?.hidden ? z.element : undefined,
    })),
    ...(sc.fields ?? []).filter((f) => !f.hidden && f.x !== undefined && f.y !== undefined && f.w !== undefined && f.h !== undefined).map((f) => ({
      key: `field:${f.field}`, on: { field: f.field } as EventRef, title: scenario.fields?.find((x) => x.id === f.field)?.title ?? f.field,
      box: { x: f.x!, y: f.y!, w: f.w!, h: f.h! }, round: false, field: true,
    })),
  ];
  const mine = (p.route?.milestones ?? []).filter((m) => m.scene === p.scene);
  // The overlay works in pixels of the frame on screen: flags and circles keep their size at any scale.
  const fw = size.w * k;
  const fh = size.h * k;
  const entryY = fh / 2;
  const FLAG = 22;
  const CIRCLE = 28;
  const inX = -SIDE / 2;
  const outX = fw + SIDE / 2;
  /** Where the flag of a milestone stands: the top right corner of its target, or on the entry circle. */
  const flagAt = (m: Milestone): { x: number; y: number } | null => {
    if (m.on === "enter") {
      const twins = mine.filter((x) => x.on === "enter");
      const i = twins.indexOf(m);
      return { x: inX + (i - (twins.length - 1) / 2) * FLAG * 1.2, y: entryY };
    }
    const t = targets.find((x) => sameOn(x.on, m.on));
    return t ? { x: (t.box.x + t.box.w) * k, y: t.box.y * k } : null;
  };
  const endAt = (id: string): { x: number; y: number } | null => {
    if (id === `in:${p.scene}`) return { x: inX, y: entryY };
    if (id === `out:${p.scene}`) return { x: outX, y: entryY };
    const m = mine.find((x) => x.id === id);
    return m ? flagAt(m) : null;
  };
  const sel = p.selection;
  const selMs = sel?.kind === "milestone" && p.route && sel.route === p.route.id ? sel.milestone : null;
  const hasOn = (on: EventRef) => mine.some((m) => sameOn(m.on, on));
  const enterOn = mine.some((m) => m.on === "enter");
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

  const links = (p.route?.links ?? []).map((l) => ({ l, a: endAt(l.from), b: endAt(l.to) })).filter((x) => x.a && x.b);
  const title = sc.title ?? sc.id;
  const hint = p.route
    ? `Вехи маршрута «${p.route.title}»: клик по зоне, полю или входу — поставить или убрать веху · тяните от флажка к другому или к выходу — порядок · Esc — к карте`
    : "Выберите маршрут в дереве, чтобы ставить вехи · Esc — к карте";

  return (
    <div className="tb-simed-level">
      <Breadcrumbs items={[{ label: "Карта", onClick: (e) => { e.preventDefault(); p.onBack(); } }, { label: title }]} />
      <div className="tb-simed-scenelegend" aria-label="Легенда">
        {p.route && (
          <span className="tb-simed-scenelegend__item">
            <span className="tb-simed-scenelegend__line" style={{ borderTopColor: p.color }} />
            {p.route.title}
          </span>
        )}
        <span className="tb-simed-scenelegend__item"><span className="tb-simed-scenelegend__disc"><Icon name="flag" size={10} /></span>веха</span>
        <span className="tb-simed-scenelegend__item"><span className="tb-simed-scenelegend__ring" />вход в сцену</span>
        <span className="tb-simed-scenelegend__item"><span className="tb-simed-scenelegend__dot" />выход из сцены</span>
        <span className="tb-simed-scenelegend__item"><Icon name="arrow-right" size={14} />следующая веха</span>
        {targets.some((t) => t.hiddenBy) && (
          <span className="tb-simed-scenelegend__item"><span className="tb-simed-scenelegend__later" />зона скрытого элемента</span>
        )}
      </div>
      <Text variant="body-s" tone="muted">{hint}</Text>
      <div ref={box} className={`tb-simed-level__stage${p.route ? "" : " is-idle"}`} style={{ ["--tb-route" as string]: p.color }}>
        <div
          className="tb-simed-level__frame"
          style={{ width: fw, height: fh, marginLeft: SIDE }}
          onPointerMove={moveDrag}
        >
          <div style={{ position: "absolute", inset: 0, width: size.w, height: size.h, transform: `scale(${k})`, transformOrigin: "0 0" }}>
            {(sc.elements ?? []).filter((el) => !el.hidden).map((el) => {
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
                title={`${t.title}${t.hiddenBy ? `. Появляется по реакции: элемент «${t.hiddenBy}» скрыт при входе на сцену` : ""}${hasOn(t.on) ? " — веха маршрута, клик убирает" : ""}`}
                aria-label={t.title}
                aria-pressed={hasOn(t.on)}
                disabled={!p.route}
                onClick={() => p.onToggle(t.on)}
              />
            ))}
          </div>
          <div className="tb-simed-level__overlay">
            <svg className="tb-simed-level__links" viewBox={`${-SIDE} 0 ${fw + SIDE * 2} ${fh}`} style={{ left: -SIDE, width: fw + SIDE * 2, height: fh }} aria-hidden="true">
              <defs>
                <marker id="tb-level-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill={p.color} />
                </marker>
              </defs>
              {links.map(({ l, a, b }) => (
                <line key={`${l.from}>${l.to}`} x1={a!.x} y1={a!.y} x2={b!.x} y2={b!.y} stroke={p.color} strokeWidth={3} markerEnd="url(#tb-level-arrow)" />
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
              title={entries > 1
                ? `Вход на сцену — вех входа ${entries}: каждую убирают через её флажок; тяните к вехе, которая должна идти первой`
                : enterOn ? "Вход на сцену — веха маршрута, клик убирает; тяните к вехе, которая должна идти первой" : "Вход на сцену: клик — сделать вехой; тяните к вехе, которая должна идти первой"}
              role="button"
              aria-label="Вход на сцену"
              onPointerDown={startDrag(`in:${p.scene}`)}
              onPointerUp={endDrag(() => p.onToggle("enter"))}
            />
            <span
              className="tb-simed-level__circle is-exit"
              data-end={`out:${p.scene}`}
              style={{ left: outX - CIRCLE / 2, top: entryY - CIRCLE / 2, width: CIRCLE, height: CIRCLE }}
              title="Выход из сцены: отпустите стрелку здесь — после этой вехи сцена закончена"
              aria-label="Выход из сцены"
            />
            {mine.map((m) => {
              const at = flagAt(m);
              if (!at) return null;
              const name = milestoneTitle(scenario, device, m);
              return (
                <span
                  key={m.id}
                  data-end={m.id}
                  className={`tb-simed-level__flag${selMs === m.id ? " is-selected" : ""}`}
                  style={{ left: at.x - FLAG / 2, top: at.y - FLAG / 2, width: FLAG, height: FLAG }}
                  title={`Веха: ${name}. Клик — свойства, тяните — порядок`}
                  role="button"
                  aria-label={`Веха «${name}»`}
                  onPointerDown={startDrag(m.id)}
                  onPointerUp={endDrag(() => { if (p.route) p.onSelect({ kind: "milestone", device: device.id, route: p.route.id, milestone: m.id }); })}
                >
                  <Icon name="flag" size={13} />
                </span>
              );
            })}
          </div>
        </div>
      </div>
      <Text variant="caption" tone="muted">{`${title} · вех маршрута на сцене: ${mine.length}`}</Text>
    </div>
  );
}
