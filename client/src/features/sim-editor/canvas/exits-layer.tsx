/**
 * @module features/sim-editor/canvas/exits-layer
 * @description The layer «Показывать выходы со сцены» (decision 126; cards 6.16, 10.34): every reaction of the scene
 * that leaves it — «Перейти на сцену», «Завершить прогон», «Провал» — as a plaque beyond the right edge of the
 * screenshot, with a link from the source of its event: the right edge of a zone, of a field place, of a menu place,
 * a plaque of a key binding under the frame, the mark of entering the scene left of the frame. Several events to one
 * target make one plaque with a counter. Beyond the left edge the entries: «Старт прогона» on the starting scene, then a
 * plaque per scene whose reactions lead here, each with a short arrow into the frame. A link under a condition, in
 * «Иначе» or delayed is dashed and carries a short mark «если», «иначе», «если · 0,3 с»; the condition itself is in the
 * tip and in the properties of the scene.
 *
 * The layer only shows (step 1 of PLAN_sim_transitions.md): nothing here changes the scenario. Plaques are sized in CSS
 * pixels and stand at a fixed distance from the frame whatever the scale; the window keeps gutters for them
 * ({@link EXITS_GUTTER}). Plaques that do not fit the height of the frame go on below it.
 */
import type { CSSProperties } from "react";
import type { Box, Scenario, Scene, Variant } from "@shared/sim/contract";
import {
  deviceTransitions, isConditional, sceneEntries, sceneExits, targetKey, type Transition,
} from "@shared/sim/transitions";
import { frameOf } from "../document/objects";
import { Icon } from "../window/icons";
import {
  eventsText, targetColor, targetIcon, targetTitle, transitionCondition, transitionEvent, transitionMark,
} from "../inspector/transition-panels";

/** The room the window keeps around the frame while the layer is on, CSS pixels (decision П-6). */
export interface ExitsGutter {
  left: number;
  right: number;
  bottom: number;
}

/**
 * The gutters of the layer for the width of the view: a fifth of it on each side, 120 to 192 px, so a narrow view
 * keeps a frame to look at and the plaques get narrower instead.
 *
 * @param viewW - The width of the view, CSS pixels.
 * @returns The gutters.
 */
export function exitsGutter(viewW: number): ExitsGutter {
  const side = Math.round(Math.min(192, Math.max(120, viewW * 0.22)));
  return { left: side, right: side, bottom: 56 };
}

/** The widest plaque for a gutter: it leaves room for the arrow of an entry and the gap of an exit. */
export const plaqueWidth = (g: ExitsGutter) => g.left - 32;

/** Distances in CSS pixels, turned into scene units by the scale. */
const PLAQUE_GAP = 16;
const LINK_GAP = 8;
const ROW = 32;
const EDGE = 14;
const KEY_W = 120;
const ENTRY_LEN = 18;

/** One placed plaque of an exit. */
interface Placed {
  key: string;
  y: number;
}

/**
 * The heights of the plaques: in the order of the mean height of their sources, so the links cross as little as they
 * can, at least a row apart, inside the frame while they fit and below it when they do not.
 *
 * @param items - The plaques with the mean height of their sources.
 * @param h - The height of the frame, scene units.
 * @param row - The least distance between plaques, scene units.
 * @param edge - The least distance from the top and the bottom, scene units.
 * @returns The height of each plaque.
 */
export function placeRows(items: Placed[], h: number, row: number, edge: number): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const ys = sorted.map((it) => Math.min(Math.max(it.y, edge), h - edge));
  for (let i = 0; i < ys.length; i += 1) ys[i] = Math.max(ys[i], i ? ys[i - 1] + row : edge);
  // Pushed past the bottom: move up as far as the top allows, the rest goes on below the frame.
  for (let i = ys.length - 1; i >= 0; i -= 1) ys[i] = Math.min(ys[i], i === ys.length - 1 ? h - edge : ys[i + 1] - row);
  for (let i = 0; i < ys.length; i += 1) ys[i] = Math.max(ys[i], i ? ys[i - 1] + row : edge);
  return new Map(sorted.map((it, i) => [it.key, ys[i]]));
}

/**
 * The box of the frames of a menu place that an item stands in, or of the whole place.
 *
 * @param scene - The scene.
 * @param menu - The menu the item belongs to.
 * @param item - The item; absent — the whole place.
 * @returns The box, or `undefined`.
 */
function menuBox(scene: Scene, menu: string, item?: string): Box | undefined {
  const frames = (scene.menus ?? []).flatMap((pl) => [...(pl.items ?? []), ...(pl.levels ?? []).flatMap((l) => l.items)]);
  const own = item ? frames.find((f) => f.item === item) : undefined;
  if (own) return own;
  const place = (scene.menus ?? []).find((pl) => pl.menu === menu) ?? scene.menus?.[0];
  const all = place?.items ?? [];
  if (!all.length) return undefined;
  const x = Math.min(...all.map((f) => f.x));
  const y = Math.min(...all.map((f) => f.y));
  return { x, y, w: Math.max(...all.map((f) => f.x + f.w)) - x, h: Math.max(...all.map((f) => f.y + f.h)) - y };
}

/** Props of {@link ExitsLayer}. */
export interface ExitsLayerProps {
  scenario: Scenario;
  device: Variant;
  scene: Scene;
  /** The size of the frame, scene units. */
  size: { w: number; h: number };
  /** The scale of the view: CSS pixels per scene unit. */
  scale: number;
  /** Where the frame stands in its parent, CSS pixels. */
  style: CSSProperties;
  /** The gutters around the frame: the widest plaque follows them. */
  gutter: ExitsGutter;
  /** A plaque opens its scene: by a double click on the canvas, by a click on the second level of the map. */
  openOn: "click" | "dblclick";
  onOpenScene: (scene: string) => void;
}

/**
 * The layer.
 *
 * @param p - The scene, the frame and where a plaque leads.
 * @returns The layer.
 */
export function ExitsLayer(p: ExitsLayerProps) {
  const { scenario: s, device: v, scene, size } = p;
  const k = p.scale || 1;
  const u = (px: number) => px / k;
  const all = deviceTransitions(s, v).all;
  const exits = sceneExits(all, scene.id);
  const entries = sceneEntries(all, scene.id, v.scenes.map((x) => x.id));
  const start = v.start === scene.id;
  const titleOf = (id: string) => v.scenes.find((x) => x.id === id)?.title ?? id;

  // Key bindings with an exit get a plaque under the frame, from the right part leftwards.
  const keys = (scene.keys ?? []).filter((kb) => exits.some((e) => e.via.some((t) => t.source.kind === "key" && t.source.key === kb.id)));
  const keyAt = (id: string): [number, number] => {
    const i = keys.findIndex((kb) => kb.id === id);
    return [size.w - u(KEY_W / 2 + 8) - i * u(KEY_W + 8), size.h + u(28)];
  };
  const enterAt: [number, number] = [-u(LINK_GAP), size.h / 2];
  const from = (t: Transition): [number, number] => {
    const src = t.source;
    const right = (b: Box | undefined): [number, number] => (b ? [b.x + b.w, b.y + b.h / 2] : enterAt);
    switch (src.kind) {
      case "enter": return enterAt;
      case "zone": return right(frameOf(s, scene, { kind: "zone", id: src.zone }));
      case "field": return right(frameOf(s, scene, { kind: "field", id: src.field }));
      case "key": { const [x, y] = keyAt(src.key); return [x, y - u(12)]; }
      case "menu": return right(menuBox(scene, src.menu, src.item));
      default: return right(menuBox(scene, src.menu));
    }
  };

  const rows = placeRows(
    exits.map((e) => ({ key: targetKey(e.to), y: e.via.reduce((sum, t) => sum + Math.min(from(t)[1], size.h), 0) / e.via.length })),
    size.h, u(ROW), u(EDGE),
  );
  const endX = size.w + u(LINK_GAP);
  const markSize = u(10);
  const markers = [...new Set(exits.map((e) => targetColor(e.to)).concat("var(--ou-neutral-900)"))];
  const markerId = (c: string) => `tb-simed-exit-arrow-${markers.indexOf(c)}`;
  const pct = (x: number, total: number) => `${(x / total) * 100}%`;
  const enterUsed = exits.some((e) => e.via.some((t) => t.source.kind === "enter"));

  const lines: React.ReactNode[] = [];
  const marks: React.ReactNode[] = [];
  let n = 0;
  for (const e of exits) {
    const y2 = rows.get(targetKey(e.to)) ?? size.h / 2;
    const color = targetColor(e.to);
    for (const t of e.via) {
      const [x1, y1] = from(t);
      const cond = isConditional(t);
      const tip = `${transitionEvent(s, v, t)} → ${targetTitle(v, t.to)}${transitionCondition(s, t) ? ` — ${transitionCondition(s, t)}` : ""}`;
      lines.push(
        <g key={`l${n}`}>
          <line className="tb-simed-exitlink__halo" x1={x1} y1={y1} x2={endX} y2={y2} />
          <line className={`tb-simed-exitlink${cond ? " is-cond" : ""}`} x1={x1} y1={y1} x2={endX} y2={y2} style={{ stroke: color }} markerEnd={`url(#${markerId(color)})`}>
            <title>{tip}</title>
          </line>
        </g>,
      );
      const mark = transitionMark(t);
      if (mark) {
        // Neighbouring links alternate the place of their marks, so the marks of close links do not touch.
        const at = n % 2 ? 0.58 : 0.42;
        marks.push(
          <span key={`m${n}`} className="tb-simed-exitmark" style={{ left: pct(x1 + (endX - x1) * at, size.w), top: pct(y1 + (y2 - y1) * at, size.h), ["--rc" as string]: color }} title={tip}>
            {mark}
          </span>,
        );
      }
      n += 1;
    }
  }

  const open = (scene: string | null) => {
    const on = { onPointerDown: (ev: React.PointerEvent) => ev.stopPropagation() };
    if (!scene) return on;
    const go = (ev: React.SyntheticEvent) => { ev.stopPropagation(); p.onOpenScene(scene); };
    return p.openOn === "click"
      ? { ...on, role: "button", tabIndex: 0, onClick: go, onKeyDown: (ev: React.KeyboardEvent) => { if (ev.key === "Enter") go(ev); } }
      : { ...on, role: "button", tabIndex: 0, onDoubleClick: go, onKeyDown: (ev: React.KeyboardEvent) => { if (ev.key === "Enter") go(ev); } };
  };

  // Entries: «Старт прогона» first, then the scenes in their order, spread around the middle of the frame.
  const entryList: { id: string | null; title: string; tip: string; cond: boolean; count: number }[] = [
    ...(start ? [{ id: null, title: "Старт прогона", tip: "Старт прогона: прогон начинается с этой сцены", cond: false, count: 0 }] : []),
    ...entries.map((en) => ({
      id: en.from, title: titleOf(en.from), tip: `${titleOf(en.from)}: ${eventsText(s, v, en.via)}`, cond: en.via.every(isConditional), count: en.via.length,
    })),
  ];
  // Entries never overlap: when they do not fit the height of the frame they go on below it.
  const gap = u(ROW);
  const top = Math.max(u(EDGE), (size.h - gap * (entryList.length - 1)) / 2);

  return (
    <div className="tb-simed-exits" style={{ ...p.style, ["--tb-exit-w" as string]: `${plaqueWidth(p.gutter)}px` }} aria-label="Входы и выходы сцены">
      <svg className="tb-simed-exits__svg" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          {markers.map((c) => (
            <marker key={c} id={markerId(c)} markerUnits="userSpaceOnUse" markerWidth={markSize} markerHeight={markSize} viewBox="0 0 10 10" refX="9" refY="5" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" style={{ fill: c }} />
            </marker>
          ))}
        </defs>
        {entryList.map((en, i) => {
          const y = top + i * gap;
          return (
            <g key={`e${en.id ?? "start"}`}>
              <line className="tb-simed-exitlink__halo" x1={-u(ENTRY_LEN + 6)} y1={y} x2={-u(4)} y2={y} />
              <line
                className={`tb-simed-exitlink${en.cond ? " is-cond" : ""}`}
                x1={-u(ENTRY_LEN + 6)} y1={y} x2={-u(4)} y2={y}
                style={{ stroke: en.id ? "var(--ou-neutral-900)" : "var(--ou-accent-default)" }}
                markerEnd={en.id ? `url(#${markerId("var(--ou-neutral-900)")})` : undefined}
              />
            </g>
          );
        })}
        {lines}
      </svg>
      {enterUsed && <span className="tb-simed-exits__enter" style={{ left: pct(enterAt[0], size.w), top: "50%" }} title="Вход на сцену" />}
      {entryList.map((en, i) => (
        <span
          key={`ep${en.id ?? "start"}`}
          className={`tb-simed-entry${en.id ? "" : " tb-simed-entry--start"}`}
          style={{ right: `calc(100% + ${ENTRY_LEN + 10}px)`, top: pct(top + i * gap, size.h) }}
          title={en.tip}
          {...open(en.id)}
        >
          <span className="tb-simed-exit__ico"><Icon name={en.id ? "log-in" : "circle-play"} size={14} /></span>
          <span className="tb-simed-exit__text">{en.title}</span>
          {en.count > 1 && <span className="tb-simed-exit__count">{en.count}</span>}
        </span>
      ))}
      {marks}
      {exits.map((e) => {
        const kind = "scene" in e.to ? "goto" : "finish" in e.to ? "finish" : "fail";
        const target = "scene" in e.to ? e.to.scene : null;
        return (
          <span
            key={`x${targetKey(e.to)}`}
            className={`tb-simed-exit tb-simed-exit--${kind}`}
            style={{ left: `calc(100% + ${PLAQUE_GAP}px)`, top: pct(rows.get(targetKey(e.to)) ?? size.h / 2, size.h) }}
            title={`${targetTitle(v, e.to)}: ${eventsText(s, v, e.via)}`}
            {...open(target)}
          >
            <span className="tb-simed-exit__ico" style={{ color: kind === "goto" ? undefined : targetColor(e.to) }}><Icon name={targetIcon(e.to)} size={14} /></span>
            <span className="tb-simed-exit__text">{targetTitle(v, e.to)}</span>
            {e.via.length > 1 && <span className="tb-simed-exit__count">{e.via.length}</span>}
          </span>
        );
      })}
      {keys.map((kb) => {
        const [x, y] = keyAt(kb.id);
        return (
          <span key={`k${kb.id}`} className="tb-simed-exits__key" style={{ left: pct(x, size.w), top: pct(y, size.h) }} title="Сочетание клавиш сцены">
            <span className="ou-kbd">{kb.keys}</span>
          </span>
        );
      })}
    </div>
  );
}

/**
 * The legend of the layer (cards 6.16, 10.34): its marks are deliberately not those of the routes — neutral plaques
 * with scene names, grey links, red only for a fail.
 *
 * @returns The legend.
 */
export function ExitsLegend() {
  const item = (sample: React.ReactNode, label: string) => (
    <span className="tb-simed-scenelegend__item">{sample}{label}</span>
  );
  const ico = (name: string, color?: string) => <span style={{ display: "inline-flex", color: color ?? "var(--ou-fg-default)" }}><Icon name={name} size={14} /></span>;
  return (
    <div className="tb-simed-scenelegend" aria-label="Легенда слоя «Входы и выходы»">
      {item(ico("log-in"), "вход: сцена, откуда приходят")}
      {item(ico("circle-play", "var(--ou-accent-default)"), "старт прогона")}
      {item(ico("arrow-right"), "выход: сцена назначения")}
      {item(ico("circle-x", "var(--ou-error-default)"), "провал")}
      {item(<span className="tb-simed-linesample" />, "переход без условия")}
      {item(<span className="tb-simed-linesample is-dashed" />, "с условием, «иначе» или задержкой")}
    </div>
  );
}
