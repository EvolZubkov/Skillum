/**
 * @module features/analytics/test/sim-map-view
 * @description Шаг П6 (PLAN_sim_trace_analytics.md, задача 4): ответ `GET .../questions/:id/simulation/map` — вид вкладки
 * «Карта» (`server/services/analytics/simulation-map.ts`), и общие для её блоков подписи и пороги.
 */

/** Исход прогона — как его называет протокол. */
export type MapOutcome = "success" | "partial" | "fail" | "exited" | "timeout" | "finale" | "declared";

/** Сетка плотности: непустые клетки `[столбец, строка, число]`. */
export interface HeatGridView {
  cell: number;
  cols: number;
  rows: number;
  cells: Array<[number, number, number]>;
  max: number;
}

/** Зона, поле или консоль состояния с кликами по ним. */
export interface MapTargetView {
  id: string;
  title: string;
  kind: "zone" | "field" | "console";
  x: number;
  y: number;
  w: number;
  h: number;
  clicks: number;
  runs: number;
}

/** Переход «Навигации». */
export interface NavTransitionView {
  from: string;
  to: string;
  fromTitle: string;
  toTitle: string;
  via: "pointer" | "tab" | "arrows";
  runs: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  idle: boolean;
}

/** Траектория прогона. */
export interface MapTrackView {
  run: string;
  who: string;
  outcome: MapOutcome;
  outcomeLabel: string;
  leftBy: string | null;
  at: number;
  points: Array<[number, number]>;
}

/** Развёртка прокручиваемого элемента. */
export interface ScrollPanoView {
  id: string;
  title: string;
  axis: "y" | "x";
  frame: { x: number; y: number; w: number; h: number };
  tiles: Array<{ file: string; offset: number; w: number; h: number }>;
  w: number;
  h: number;
  start: number;
  frameLength: number;
  clicks: HeatGridView;
  move: HeatGridView;
  totalClicks: number;
  targets: Array<{ id: string; title: string; start: number; end: number; clicks: number }>;
  runs: number;
  scrolledRuns: number;
  depths: number[];
  rowsBelow: number;
  via: { wheel: number; bar: number; key: number };
}

/** Консоль сцены. */
export interface ConsoleMapView {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  runs: number;
  commands: Array<{ address: string; template: string; runs: number; typingMs: number | null; errorRuns: number; fixedRuns: number; topError: string | null; idle: boolean }>;
  orders: {
    runs: number;
    orders: Array<{ steps: Array<{ title: string; repeat: number }>; runs: number }>;
    others: { orders: number; runs: number; maxShare: number } | null;
  };
}

/** Выбранное состояние. */
export interface MapDetailView {
  key: string;
  sceneId: string;
  title: string;
  stateLabel: string | null;
  stage: { w: number; h: number };
  images: Array<{ file: string; x: number; y: number; w: number; h: number; crop?: { top: number; right: number; bottom: number; left: number } }>;
  targets: MapTargetView[];
  runs: number;
  clicks: { grid: HeatGridView; total: number; onTargets: number; series: Array<{ x: number; y: number; runs: number }>; seriesTotal: number };
  move: { grid: HeatGridView; runs: number; medianMs: number | null; top: { title: string; kind: MapTargetView["kind"]; share: number } | null };
  input: {
    fields: Array<{ id: string; title: string; x: number; y: number; w: number; h: number; checked: boolean; runs: number; wrongRuns: number; topWrong: string | null; via: { typed: number; pasted: number; chosen: number } | null }>;
    consoles: ConsoleMapView[];
  };
  nav: {
    runs: number;
    traced: number;
    transitions: NavTransitionView[];
    total: number;
    keyboardShare: number | null;
    order: {
      majority: Array<{ id: string; title: string }>;
      scenario: Array<{ id: string; title: string }>;
      mismatch: { title: string; idleShare: number; bypassShare: number } | null;
    };
    keys: Array<{ keys: string; runs: number; idleRuns: number | null; earlyRuns: number | null }>;
    tracks: MapTrackView[];
  };
  scroll: ScrollPanoView[];
}

/** Ответ `GET .../questions/:questionId/simulation/map`. */
export interface SimulationMapView {
  runs: number;
  withProtocol: number;
  traced: number;
  read: number;
  /** `notRecorded` — прохождения в браузере без записанного следа. */
  noTrace: { fromPackage: number; fromLms: number; expired: number; notRecorded: number };
  states: Array<{ key: string; sceneId: string; title: string; stateLabel: string | null; group: string; runs: number }>;
  detail: MapDetailView | null;
}

/** Переход реже этой доли прогонов сцены стрелкой не рисуется, но остаётся в таблице (П6-13). */
export const NAV_DRAW_MIN = 0.02;
/** Доля прогонов, с которой поле на слое «Ввод» — полного цвета ошибки (П6-21). */
export const INPUT_FULL_SHARE = 0.2;

/** Толщина стрелки по доле прогонов сцены, пункты: 50 % и больше — 4, от 20 % — 3, меньше — 2 (П6-13). */
export function arrowWidth(share: number): 2 | 3 | 4 {
  return share >= 0.5 ? 4 : share >= 0.2 ? 3 : 2;
}

/** Способ перехода словами. */
export const VIA_LABEL: Record<NavTransitionView["via"], string> = { pointer: "указатель", tab: "Tab", arrows: "стрелки" };

/** Число с разрядами: «1 214». */
export function count(n: number): string {
  return n.toLocaleString("ru-RU");
}
