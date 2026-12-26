/**
 * @module features/analytics/test/sim-map-blocks
 * @description Шаг П6 (PLAN_sim_trace_analytics.md, задача 4; эскизы 2.2 — 2.9): блоки вкладки «Карта», что стоят под
 * сценой или рядом с ней, и тепловой слой.
 *
 *   - `HeatLayer` — сетка плотности кликов или движения поверх скриншота: клетка тем гуще, чем чаще (`реже — чаще`).
 *   - `InputBlock` — легенда шкалы слоя «Ввод» и таблица полей (П6-21).
 *   - `ConsoleBlock` — команды консоли и их порядок (П6-20).
 *   - `NavBlock` — легенда, итог и таблица переходов, «Порядок обхода» с расхождением (П6-13).
 *   - `PanoBlock` — развёртка прокручиваемой области: окно высотой со сцену, полоса обзора, отметки «докрутили до»,
 *     свёрнутый хвост и «Перейти к отметке» (П6-14).
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronRight } from "lucide-react";

import { Button, Card, CardBody, CardHeader, DataGrid, Select, Stack, Tag, Text } from "@skillum/ui-kit";

import { pluralize } from "@/lib/i18n";

import { percentOfShare } from "../format";
import { Labelled, Scale } from "./question-distribution";
import { TermHint } from "./term-hint";
import {
  count, type ConsoleMapView, type HeatGridView, type MapDetailView, type ScrollPanoView, VIA_LABEL,
} from "./sim-map-view";

/** Длительность «0:46». */
export function clock(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Canvas pixels per heat cell. */
const HEAT_PX = 4;
/** Radius of a cell's spot, in cells. */
const HEAT_SPOT_CELLS = 2.5;
/** The smallest radius of a spot on the screen, px. */
const HEAT_SPOT_MIN_PX = 6;
/** The opacity of the rarest cell: one click is a visible spot, the most frequent — a solid one. */
const HEAT_MIN_ALPHA = 0.4;

/**
 * Heat layer: every grid cell is a soft spot a few cells wide on a canvas stretched over the scene; the density is the
 * square root of the share of the busiest cell, floored, so that rare clicks do not vanish next to frequent ones.
 *
 * @param props - the grid
 */
export function HeatLayer({ grid }: { grid: HeatGridView }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.("2d");
    if (!canvas || !ctx) return;
    // A cell is a soft spot a few cells wide, not one pixel: a single click must stay visible after the blur.
    canvas.width = grid.cols * HEAT_PX;
    canvas.height = grid.rows * HEAT_PX;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const color = getComputedStyle(canvas).getPropertyValue("--ou-accent-default").trim() || getComputedStyle(canvas).color;
    // On a strongly reduced picture (the panorama strip) a spot of a few cells would be a pixel: not smaller than
    // HEAT_SPOT_MIN_PX on the screen.
    const shown = canvas.getBoundingClientRect().width;
    const screenPerCanvas = shown > 0 ? shown / canvas.width : 1;
    const radius = Math.max(HEAT_PX * HEAT_SPOT_CELLS, HEAT_SPOT_MIN_PX / screenPerCanvas);
    for (const [col, row, n] of grid.cells) {
      if (grid.max <= 0) continue;
      const cx = (col + 0.5) * HEAT_PX;
      const cy = (row + 0.5) * HEAT_PX;
      const spot = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      spot.addColorStop(0, color);
      spot.addColorStop(0.4, color);
      spot.addColorStop(1, "transparent");
      ctx.globalAlpha = HEAT_MIN_ALPHA + (1 - HEAT_MIN_ALPHA) * Math.sqrt(n / grid.max);
      ctx.fillStyle = spot;
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    }
    ctx.globalAlpha = 1;
  }, [grid]);
  return <canvas ref={ref} className="tb-sim-map-heat" aria-hidden="true" />;
}

/** Легенда теплового слоя и итог. */
export function HeatLegend({ summary }: { summary: string }) {
  return (
    <Stack direction="row" gap={2} align="center">
      <Text variant="body-xs" tone="muted">реже</Text>
      <span className="tb-sim-heat-legend" aria-hidden="true" />
      <Text variant="body-xs" tone="muted">чаще</Text>
      <Stack grow gap={0}><span /></Stack>
      <Text variant="body-s" tone="muted">{summary}</Text>
    </Stack>
  );
}

type InputField = MapDetailView["input"]["fields"][number];

/** «набор 58 % · вставка 42 %», «выбор из списка». */
function viaText(field: InputField): string {
  if (!field.via) return "—";
  if (field.via.chosen > 0 && field.via.typed === 0 && field.via.pasted === 0) return "выбор из списка";
  const parts = [
    field.via.typed > 0 ? `набор ${percentOfShare(field.via.typed)}` : null,
    field.via.pasted > 0 ? `вставка ${percentOfShare(field.via.pasted)}` : null,
    field.via.chosen > 0 ? `выбор ${percentOfShare(field.via.chosen)}` : null,
  ].filter(Boolean);
  return parts.join(" · ");
}

/** Слой «Ввод» под сценой: легенда шкалы и таблица полей по убыванию ошибок (П6-21). */
export function InputBlock({ fields }: { fields: InputField[] }) {
  const share = (f: InputField) => (f.runs > 0 ? f.wrongRuns / f.runs : 0);
  const rows = [...fields].sort((a, b) => Number(b.checked) - Number(a.checked) || share(b) - share(a));
  return (
    <Stack gap={3}>
      <div className="tb-sim-input-legend">
        <Text variant="body-xs" tone="muted">Цвет поля — доля прогонов, в которых поле осталось с неверным значением, %</Text>
        <span className="tb-sim-input-scale" aria-hidden="true" />
        <span className="tb-sim-input-ticks">
          <span style={{ left: 0 }}>0</span>
          <span style={{ left: "25%" }}>5</span>
          <span style={{ left: "50%" }}>10</span>
          <span style={{ left: "75%" }}>15</span>
          <span style={{ left: "100%" }}>20 и больше</span>
        </span>
      </div>
      <DataGrid
        className="tb-psy-grid"
        columns={[
          { key: "title", width: "26%", frozen: true, header: "Поле", render: (f: InputField) => <Labelled label={f.title} /> },
          { key: "wrong", width: "16%", align: "center" as const, header: "Неверно", render: (f: InputField) => (f.checked ? <Text variant="body-s">{percentOfShare(share(f))}</Text> : <Text variant="body-s" tone="muted">не проверяется</Text>) },
          { key: "top", width: "30%", header: "Частое неверное значение", render: (f: InputField) => <Text variant="body-s" tone={f.topWrong ? undefined : "muted"}>{f.topWrong ? `«${f.topWrong}»` : "—"}</Text> },
          { key: "via", width: "28%", header: "Как вводили", render: (f: InputField) => <Text variant="body-s">{viaText(f)}</Text> },
        ]}
        rows={rows}
        rowKey={(f) => f.id}
      />
    </Stack>
  );
}

/** Цепочка шагов: метки через шеврон. */
function Steps({ steps }: { steps: Array<{ title: string; repeat: number }> }) {
  return (
    <span className="tb-sim-chain">
      {steps.map((s, i) => (
        <span key={i} className="tb-sim-chain">
          {i > 0 ? <span className="tb-sim-chain__sep" aria-hidden="true"><ChevronRight size={12} /></span> : null}
          <Tag tone="neutral" variant="outline" size="s">{s.repeat > 1 ? `${s.title} ×${s.repeat}` : s.title}</Tag>
        </span>
      ))}
    </span>
  );
}

type CommandRow = ConsoleMapView["commands"][number];
type OrderRow = { key: string; steps?: Array<{ title: string; repeat: number }>; runs: number; others?: NonNullable<ConsoleMapView["orders"]["others"]> };

/**
 * Консоль сцены: таблицы «Команды» и «Порядок команд» (П6-20).
 *
 * @param props - консоль и число прогонов сцены — база долей
 */
export function ConsoleBlock({ console: c, sceneRuns }: { console: ConsoleMapView; sceneRuns: number }) {
  const share = (n: number) => (sceneRuns > 0 ? n / sceneRuns : 0);
  const orderRows: OrderRow[] = [
    ...c.orders.orders.map((o, i) => ({ key: `o${i}`, steps: o.steps, runs: o.runs })),
    ...(c.orders.others ? [{ key: "others", runs: c.orders.others.runs, others: c.orders.others }] : []),
  ];
  return (
    <Stack gap={3}>
      <DataGrid
        className="tb-psy-grid"
        columns={[
          {
            key: "template", width: "40%", frozen: true, header: "Команда",
            render: (r: CommandRow) => (
              <Stack gap={1}>
                <span className="tb-sim-cmdline"><Text variant="mono-s">{r.template}</Text></span>
                {r.idle ? <Text variant="body-xs" tone="muted">к цели не ведёт</Text> : r.topError ? <Text variant="body-xs" tone="muted">{`чаще всего — «${r.topError}»`}</Text> : null}
              </Stack>
            ),
          },
          { key: "runs", width: "18%", align: "center" as const, header: "Прогонов", render: (r: CommandRow) => <Scale share={share(r.runs)} /> },
          { key: "typing", width: "14%", align: "center" as const, header: <TermHint entry="simConsoleTyping" />, render: (r: CommandRow) => <Text variant="body-s" tone={r.typingMs === null ? "muted" : undefined}>{r.typingMs === null ? "—" : clock(r.typingMs)}</Text> },
          { key: "errors", width: "14%", align: "center" as const, header: <TermHint entry="simConsoleErrors" />, render: (r: CommandRow) => <Text variant="body-s" tone={r.errorRuns === 0 ? "muted" : undefined}>{r.errorRuns === 0 ? "—" : percentOfShare(r.errorRuns / r.runs)}</Text> },
          { key: "fixed", width: "14%", align: "center" as const, header: <TermHint entry="simConsoleFixed" />, render: (r: CommandRow) => <Text variant="body-s" tone={r.errorRuns === 0 ? "muted" : undefined}>{r.errorRuns === 0 ? "—" : percentOfShare(r.fixedRuns / r.errorRuns)}</Text> },
        ]}
        rows={c.commands}
        rowKey={(r) => r.address}
      />
      {orderRows.length > 0 ? (
        <DataGrid
          className="tb-psy-grid"
          columns={[
            {
              key: "steps", width: "75%", frozen: true, header: "Порядок команд",
              render: (r: OrderRow) => (r.steps
                ? <Steps steps={r.steps} />
                : <Labelled label="Другие порядки" sub={`${r.others!.orders} ${pluralize(r.others!.orders, "порядок", "порядка", "порядков")}, каждый реже ${Math.floor(r.others!.maxShare * 100) + 1} %`} />),
            },
            { key: "runs", width: "25%", align: "center" as const, header: "Прогонов", render: (r: OrderRow) => <Scale share={c.orders.runs > 0 ? r.runs / c.orders.runs : 0} /> },
          ]}
          rows={orderRows}
          rowKey={(r) => r.key}
        />
      ) : null}
    </Stack>
  );
}

/** Образец линии способа для легенды. */
function ViaKey({ via, width = 2 }: { via: "pointer" | "tab" | "arrows"; width?: 2 | 3 | 4 }) {
  return (
    <svg className="tb-sim-key tb-sim-act" aria-hidden="true" viewBox="0 0 32 8">
      <line x1="2" y1="4" x2="30" y2="4" className={`is-${via}`} strokeWidth={`${width}pt`} />
    </svg>
  );
}

type NavView = MapDetailView["nav"];
type NavRow = NavView["transitions"][number];

/**
 * «Навигация» под сценой: легенда в две группы, итог, таблица переходов; карточка «Порядок обхода» (П6-13).
 *
 * @param props - навигация сцены
 */
export function NavBlock({ nav }: { nav: NavView }) {
  const share = (n: number) => (nav.runs > 0 ? n / nav.runs : 0);
  const { majority, scenario, mismatch } = nav.order;
  const orderRows = [
    { key: "majority", label: "У большинства", steps: majority },
    ...(scenario.length > 0 ? [{ key: "scenario", label: "В сценарии", steps: scenario }] : []),
  ];
  const mismatchText = mismatch ? [
    `Расхождение: «${mismatch.title}» стоит в порядке фокуса сцены`,
    mismatch.idleShare >= 0.2 ? `, но заполнено заранее: ${percentOfShare(mismatch.idleShare)} проходят его Tab-ом впустую` : "",
    mismatch.bypassShare >= 0.2 ? `${mismatch.idleShare >= 0.2 ? "," : ", но"} ${percentOfShare(mismatch.bypassShare)} обходят его указателем` : "",
    ". Стоит проверить в редакторе, нужен ли полю фокус.",
  ].join("") : null;
  return (
    <Stack gap={4}>
      <Stack direction="row" gap={4} align="center" wrap>
        <Stack direction="row" gap={2} align="center">
          <Text variant="body-xs" tone="muted">Способ:</Text>
          {(["pointer", "tab", "arrows"] as const).map((via) => (
            <Stack key={via} direction="row" gap={1} align="center"><ViaKey via={via} /><Text variant="body-xs">{via === "tab" ? "Tab и Shift+Tab" : VIA_LABEL[via]}</Text></Stack>
          ))}
        </Stack>
        <Stack direction="row" gap={2} align="center">
          <Text variant="body-xs" tone="muted">Доля прогонов сцены:</Text>
          {([[4, "50 % и больше"], [3, "20–50 %"], [2, "меньше 20 %"]] as const).map(([w, label]) => (
            <Stack key={w} direction="row" gap={1} align="center"><ViaKey via="pointer" width={w} /><Text variant="body-xs">{label}</Text></Stack>
          ))}
        </Stack>
        <Text variant="body-xs" tone="muted">номер — порядок обхода у большинства</Text>
        <Stack grow gap={0}><span /></Stack>
        <Text variant="body-s" tone="muted">
          {`переходов на сцене ${count(nav.total)}${nav.keyboardShare !== null ? ` · клавиатурой ${percentOfShare(nav.keyboardShare)}` : ""}`}
          {nav.traced < nav.runs ? ` · переходы указателем — по следу ${nav.traced} ${pluralize(nav.traced, "прогона", "прогонов", "прогонов")} из ${nav.runs}` : ""}
        </Text>
      </Stack>
      {nav.transitions.length > 0 ? (
        <DataGrid
          className="tb-psy-grid"
          columns={[
            { key: "pair", width: "56%", frozen: true, header: "Переход", render: (r: NavRow) => <Labelled label={`«${r.fromTitle}» → «${r.toTitle}»`} sub={r.idle ? "поле заполнено заранее: шаг Tab впустую" : undefined} /> },
            { key: "via", width: "20%", align: "center" as const, header: "Способ", render: (r: NavRow) => <Text variant="body-s">{VIA_LABEL[r.via]}</Text> },
            { key: "runs", width: "24%", align: "center" as const, header: <TermHint entry="simNavRuns" />, render: (r: NavRow) => <Scale share={share(r.runs)} /> },
          ]}
          rows={nav.transitions}
          rowKey={(r) => `${r.from}>${r.to}>${r.via}`}
        />
      ) : null}
      {majority.length > 0 || scenario.length > 0 ? (
        <Card variant="outlined">
          <CardHeader title="Порядок обхода" subtitle="Как обходили поля у большинства и куда ведёт Tab в сценарии" />
          <CardBody>
            <Stack gap={3}>
              <DataGrid
                className="tb-psy-grid"
                columns={[
                  { key: "label", width: "24%", frozen: true, header: "Порядок", render: (r: (typeof orderRows)[number]) => <Labelled label={r.label} /> },
                  { key: "steps", width: "76%", header: "Поля", render: (r: (typeof orderRows)[number]) => <Steps steps={r.steps.map((s) => ({ title: s.title, repeat: 1 }))} /> },
                ]}
                rows={orderRows}
                rowKey={(r) => r.key}
              />
              {mismatchText ? <Text variant="body-s">{mismatchText}</Text> : null}
            </Stack>
          </CardBody>
        </Card>
      ) : null}
    </Stack>
  );
}

/** Ширина развёртки в окне, пиксели. */
const PANO_WIDTH = 240;

/** Отметка «докрутили до». */
/** Height of a mark's label on the panorama, px: marks closer than this would overlap. */
const PANO_LABEL_PX = 20;

interface PanoMark {
  key: string;
  at: number;
  label: string;
  button: string;
}

/** Доля прогонов, увидевших глубину. */
function reached(depths: readonly number[], at: number): number {
  return depths.length > 0 ? depths.filter((d) => d >= at).length / depths.length : 0;
}

/**
 * Развёртка прокручиваемой области (П6-14): окно высотой со сцену, полоса обзора слева, отметки и свёрнутый хвост.
 *
 * @param props - развёртки состояния, слой (клики или движение) и высота окна — высота сцены на экране
 */
export function PanoBlock({ panos, layer, windowSize }: { panos: ScrollPanoView[]; layer: "clicks" | "move"; windowSize: number }) {
  const [chosen, setChosen] = useState(panos[0]?.id ?? "");
  const pano = panos.find((p) => p.id === chosen) ?? panos[0];
  const windowRef = useRef<HTMLDivElement | null>(null);
  const [offset, setOffset] = useState(0);
  if (!pano) return null;
  const vertical = pano.axis === "y";
  const cross = vertical ? pano.w : pano.h;
  const length = vertical ? pano.h : pano.w;
  const k = PANO_WIDTH / cross;
  const deepest = Math.max(pano.start + pano.frameLength, ...pano.depths);
  const drawn = Math.min(length, deepest);
  const drawnPx = drawn * k;
  const windowPx = Math.max(PANO_WIDTH, windowSize);
  const windowed = drawnPx > windowPx;
  const along = (start: number, size: number) => (vertical ? { top: start * k, height: size * k } : { left: start * k, width: size * k });
  const firstEnd = pano.start + pano.frameLength;
  const top = pano.targets.find((t) => t.clicks > 0);
  const marks: PanoMark[] = [
    { key: "first", at: firstEnd, label: `первый экран · дальше — ${percentOfShare(pano.depths.length > 0 ? pano.depths.filter((d) => d > firstEnd).length / pano.depths.length : 0)}`, button: `Первый экран · ${percentOfShare(1)}` },
    ...(top ? [{ key: "top", at: top.end, label: `до «${top.title}» — ${percentOfShare(reached(pano.depths, top.end))}`, button: `«${top.title}» · ${percentOfShare(reached(pano.depths, top.end))}` }] : []),
    ...(deepest > firstEnd ? [{ key: "deep", at: deepest, label: `самая глубокая точка — ${percentOfShare(reached(pano.depths, deepest))}`, button: `Самая глубокая точка · ${percentOfShare(reached(pano.depths, deepest))}` }] : []),
  ];
  // Marks closer than a label's height (the deepest point at the row clicked most): the upper label is lifted by a
  // label, so that the labels stack instead of overlapping. Below the lowest line there may be no room — the strip ends there.
  const lift = new Map<string, number>();
  const sorted = [...marks].sort((a, b) => b.at - a.at);
  sorted.forEach((m, i) => {
    const lower = sorted[i - 1];
    lift.set(m.key, lower && (lower.at - m.at) * k < PANO_LABEL_PX ? (lift.get(lower.key) ?? 0) + 1 : 0);
  });
  const goTo = (at: number) => {
    const el = windowRef.current;
    if (!el) return;
    const target = Math.max(0, at * k - windowPx / 2);
    if (vertical) el.scrollTop = target;
    else el.scrollLeft = target;
    setOffset(target);
  };
  const grid = layer === "clicks" ? pano.clicks : pano.move;
  const scrolled = pano.scrolledRuns;
  const viaShare = (n: number) => percentOfShare(scrolled > 0 ? n / scrolled : 0);
  const clicksOn = pano.targets.filter((t) => t.clicks > 0).slice(0, 2);
  const summary = [
    `кликов в области ${count(pano.totalClicks)}`,
    clicksOn.length > 0 ? clicksOn.map((t) => `по «${t.title}» ${percentOfShare(pano.totalClicks > 0 ? t.clicks / pano.totalClicks : 0)}`).join(", ") : null,
    scrolled > 0 ? `прокручивали колесом ${viaShare(pano.via.wheel)}, полосой ${viaShare(pano.via.bar)}, клавишами ${viaShare(pano.via.key)}` : "не прокручивали",
  ].filter(Boolean).join(" · ");
  // The overview: the whole drawn area pressed into the window's length.
  const ko = windowPx / length;
  const heatAlong = new Map<number, number>();
  for (const [col, row, n] of grid.cells) {
    const at = (vertical ? row : col) * grid.cell;
    heatAlong.set(at, (heatAlong.get(at) ?? 0) + n);
  }
  const heatMax = Math.max(1, ...heatAlong.values());
  const overviewAlong = (start: number, size: number) => (vertical ? { top: start * ko, height: Math.max(2, size * ko) } : { left: start * ko, width: Math.max(2, size * ko) });

  const strip = (
    <div className="tb-sim-pano" style={vertical ? { height: drawnPx } : { width: drawnPx, height: PANO_WIDTH }}>
      {pano.tiles.filter((t) => t.offset < drawn).map((t) => (
        <img key={`${t.file}-${t.offset}`} src={t.file} alt="" style={vertical ? { top: t.offset * k, height: t.h * k } : { left: t.offset * k, width: t.w * k, top: 0, height: "100%" }} />
      ))}
      <span className="tb-sim-pano__fold" style={{ ...along(pano.start, pano.frameLength), ...(vertical ? {} : { top: 0, bottom: 0 }) }} aria-hidden="true" />
      {/* Over the mark labels: a spot of the row clicked most sits right above its mark line, under the label. */}
      <div style={{ position: "absolute", left: 0, top: 0, width: vertical ? "100%" : length * k, height: vertical ? length * k : "100%", zIndex: 2 }}>
        <HeatLayer grid={grid} />
      </div>
      {marks.map((m) => (
        <span key={m.key} className="tb-sim-pano__line" style={vertical ? { top: m.at * k } : { left: m.at * k }}>
          <span className="tb-sim-pano__label" style={{ "--tb-lift": lift.get(m.key) ?? 0 } as CSSProperties}><Text variant="body-xs">{m.label}</Text></span>
        </span>
      ))}
    </div>
  );

  return (
    <div className="tb-sim-pano-box">
      {panos.length > 1 ? (
        <Select size="s" aria-label="Прокручиваемая область" value={pano.id} onChange={(v: string) => setChosen(v)} options={panos.map((p) => ({ value: p.id, label: p.title }))} />
      ) : null}
      <Text variant="body-s" tone="muted">{`Развёртка «${pano.title}»`}</Text>
      {windowed ? (
        <div className="tb-sim-pano-pair">
          <div
            className="tb-sim-pano-overview"
            style={vertical ? { height: windowPx } : { width: windowPx, height: 20 }}
            role="presentation"
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              goTo(((vertical ? e.clientY - box.top : e.clientX - box.left) / ko));
            }}
          >
            {[...heatAlong.entries()].map(([at, n]) => (
              <span key={at} className="tb-sim-pano-overview__heat" style={{ ...overviewAlong(at, grid.cell), opacity: Math.sqrt(n / heatMax) }} />
            ))}
            {marks.map((m) => <span key={m.key} className="tb-sim-pano-overview__mark" style={vertical ? { top: m.at * ko } : { left: m.at * ko }} />)}
            {drawn < length ? <span className="tb-sim-pano-overview__tail" style={vertical ? { top: drawn * ko } : { left: drawn * ko }} /> : null}
            <span className="tb-sim-pano-overview__view" style={overviewAlong(offset / k, windowPx / k)} />
          </div>
          <div
            ref={windowRef}
            className="tb-sim-pano-window"
            style={vertical ? { height: windowPx } : { width: windowPx, overflowX: "auto", overflowY: "hidden" }}
            onScroll={(e) => setOffset(vertical ? e.currentTarget.scrollTop : e.currentTarget.scrollLeft)}
            data-testid="sim-pano-window"
          >
            {strip}
            {drawn < length ? <PanoTail rows={pano.rowsBelow} /> : null}
          </div>
        </div>
      ) : (
        <div className="tb-sim-pano-window">
          {strip}
          {drawn < length ? <PanoTail rows={pano.rowsBelow} /> : null}
        </div>
      )}
      {windowed ? (
        <Stack gap={1}>
          <Text variant="body-xs" tone="muted">Перейти к отметке</Text>
          {marks.map((m) => <Button key={m.key} size="s" variant="ghost" onClick={() => goTo(m.at)}>{m.button}</Button>)}
        </Stack>
      ) : null}
      <Text variant="body-s" tone="muted">{summary}</Text>
    </div>
  );
}

/** Свёрнутый хвост развёртки: ниже самой глубокой точки не докручивал никто. */
function PanoTail({ rows }: { rows: number }) {
  return (
    <div className="tb-sim-pano-tail">
      <Text variant="body-xs">Ниже не докручивал никто</Text>
      {rows > 0 ? <Text variant="body-xs" tone="muted">{`ещё ${count(rows)} ${pluralize(rows, "строка", "строки", "строк")}`}</Text> : null}
    </div>
  );
}

