/**
 * @module features/sim-editor/inspector/route-panels
 * @description The properties of «Маршруты» and of one route (step Р2; cards 10.1, 10.2, 10.3, 10.27; decisions 82,
 * Э7-1, Э7-7, Э7-8). «Маршруты» of a device: the best path to the goal, the table comparing the routes — rating,
 * milestones, cost — and «Оценка, если путь не совпал с маршрутами»; without routes, what a route is and «Новый
 * маршрут». A route: its name and rating, how it counts in the score, the scenes of its walk and its errors. The costs
 * come from the Web Worker of the window: while it computes, the numbers read «Считается…».
 */
import { Button, DataGrid, EmptyState, FormField, Text, Tooltip, type DataGridColumn } from "@skillum/ui-kit";
import type { Route, Scenario, Variant } from "@shared/sim/contract";
import { setSettings } from "../document/scenario-props";
import { isRating, routeScenes, setRouteProps } from "../document/routes";
import { routeColor } from "../tree/tree-model";
import type { OptimumState } from "../routes/use-optimum";
import type { RouteNumbers } from "../routes/optimum-calc";
import { CommitInput } from "./fields";
import { decimalText, parseDecimal, SHARE_ERROR } from "./cost-fields";
import type { ApplyEdit } from "./object-panels";
import { Icon } from "../window/icons";

/** What is said while the numbers are computed. */
const BUSY = "Считается…";

/** Why «Записать маршрут» waits: recording a route belongs to the map of stage Э8 (decision Э7-1). */
const MAP_LATER = "Появится на следующих этапах редактора";

/**
 * A cost in steps, Russian decimal comma.
 *
 * @param n - The cost.
 * @returns «10,5».
 */
const costText = (n: number) => decimalText(Math.round(n * 100) / 100);

/**
 * The cost cell of a route: the number, «Считается…», or why it is not there.
 *
 * @param st - The state of the numbers.
 * @param r - The route's numbers.
 * @returns The text.
 */
function costOf(st: OptimumState, r: RouteNumbers | undefined): string {
  if (st.status === "busy" || st.status === "idle") return BUSY;
  if (st.status === "error") return "не посчитано";
  if (!r) return "—";
  if (r.status === "found") return costText(r.cost!);
  return r.status === "limit" ? "не посчитано" : "не дойти";
}

/** Props of {@link RoutesPanel}. */
export interface RoutesPanelProps {
  scenario: Scenario;
  device: Variant;
  optimum: OptimumState;
  apply: ApplyEdit;
  onOpenRoute: (route: string) => void;
  onNewRoute: () => void;
}

/**
 * «Маршруты» of a device (cards 10.1, 10.27).
 *
 * @param p - The scenario, the device, the numbers and the actions.
 * @returns The panel.
 */
export function RoutesPanel(p: RoutesPanelProps) {
  const routes = p.device.routes ?? [];
  if (!routes.length) {
    return (
      <EmptyState
        layout="inline"
        art={<Icon name="route" size={24} />}
        title="Маршрутов пока нет"
        description="Маршрут — путь к цели, который вы считаете правильным: переходы между сценами и вехи внутри них. Самый дешёвый маршрут — лучший путь до цели, с ним сравнивают прогон участника. Маршруты у каждого устройства свои."
        actions={<Button variant="primary" size="s" leadingIcon={<Icon name="plus" />} onClick={p.onNewRoute}>Новый маршрут</Button>}
      />
    );
  }
  const st = p.optimum;
  const numbers = st.status === "done" ? st.result.routes : [];
  const best = st.status === "done" ? st.result.best : null;
  const bestRoute = best ? routes.find((r) => r.id === best.route) : undefined;
  const other = p.scenario.settings?.otherRouteRating;
  const rows = routes.map((r, i) => ({ id: r.id, r, i, n: numbers.find((x) => x.route === r.id) }));
  const columns: DataGridColumn<(typeof rows)[number]>[] = [
    {
      key: "title", header: "Маршрут",
      render: (x) => <span className="tb-simed-routecell"><span className="tb-simed-layer__swatch" style={{ background: routeColor(x.i) }} />{x.r.title}</span>,
    },
    { key: "rating", header: "Оценка", align: "right", width: "72px", render: (x) => decimalText(x.r.rating) },
    { key: "marks", header: "Вех", align: "right", width: "56px", render: (x) => String(x.r.milestones.length) },
    { key: "cost", header: "Стоимость", align: "right", width: "104px", render: (x) => costOf(st, x.n) },
  ];
  let bestBody: React.ReactNode;
  if (st.status === "busy" || st.status === "idle") bestBody = <Text variant="body-s" tone="muted">{BUSY}</Text>;
  else if (st.status === "error") bestBody = <Text variant="body-s" tone="muted">{`Не посчитано: ${st.reason}`}</Text>;
  else if (!best || !bestRoute) {
    const limit = numbers.some((x) => x.status === "limit");
    bestBody = <Text variant="body-s" tone="muted">{limit ? "Не посчитано: перебор путей упёрся в предел" : "Ни по одному маршруту не дойти до цели"}</Text>;
  } else {
    bestBody = (
      <div className="ou-stack ou-stack--gap-0">
        <Text variant="body-m" weight="semibold">{`Маршрут «${bestRoute.title}»`}</Text>
        <Text variant="body-s">{`Цена ${costText(best.cost)} · действий ${best.actions}`}</Text>
      </div>
    );
  }
  const commitOther = (t: string): string | null => {
    const n = parseDecimal(t);
    if (Number.isNaN(n) || (n !== null && !isRating(n))) return SHARE_ERROR;
    p.apply("Изменить оценку вне маршрутов", (d) => setSettings(d, { otherRouteRating: n ?? undefined }));
    return null;
  };
  return (
    <>
      <FormField
        label="Лучший путь до цели"
        hint="Самый дешёвый из маршрутов этого устройства, при котором проходят проверки цели. С ним сравнивают прогон участника: эффективность = цена этого пути / цена прогона. У каждого устройства свои маршруты, поэтому и лучший путь свой."
      >
        {bestBody}
      </FormField>
      <DataGrid
        aria-label="Сравнение маршрутов"
        columns={columns}
        rows={rows}
        rowKey={(x) => x.id}
        onRowClick={(x) => p.onOpenRoute(x.r.id)}
      />
      <Text variant="caption" tone="muted">Стоимость — цена самого дешёвого пути до цели через вехи маршрута. Клик по строке открывает маршрут.</Text>
      <FormField
        label={(
          <span className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
            Оценка, если путь не совпал с маршрутами
            <Tooltip wrap placement="bottom" content="Участник дошёл до цели путём, которого нет среди маршрутов. Его эффективность умножается на эту оценку от 0 до 1 — так же, как на оценку маршрута. Пусто — без снижения: считается только, насколько путь длиннее самого короткого.">
              <span role="img" aria-label="Пояснение" tabIndex={0} style={{ display: "inline-flex" }}><Icon name="info" size={14} /></span>
            </Tooltip>
          </span>
        )}
      >
        <CommitInput value={other === undefined ? "" : decimalText(other)} label="Оценка, если путь не совпал с маршрутами" placeholder="без снижения" onCommit={commitOther} />
      </FormField>
    </>
  );
}

/** Props of {@link RouteSummary}. */
export interface RouteSummaryProps {
  scenario: Scenario;
  device: Variant;
  route: Route;
  optimum: OptimumState;
  /** The route's errors from the checks. */
  errors: string[];
  apply: ApplyEdit;
  onOpenScene: (scene: string) => void;
}

/**
 * The summary of a route (cards 10.2, 10.3): the route is drawn on the map of stage Э8; here — its name and rating,
 * how it counts in the score, the scenes of its walk with their milestones, errors.
 *
 * @param p - The route, the numbers and the actions.
 * @returns The panel.
 */
export function RouteSummary(p: RouteSummaryProps) {
  const r = p.route;
  const st = p.optimum;
  const n = st.status === "done" ? st.result.routes.find((x) => x.route === r.id) : undefined;
  const best = st.status === "done" ? st.result.best : null;
  const threshold = p.scenario.settings?.minEfficiency;
  const commitTitle = (t: string): string | null => {
    if (!t.trim()) return "Название не может быть пустым";
    p.apply("Переименовать маршрут", (d) => setRouteProps(d, p.device.id, r.id, { title: t }));
    return null;
  };
  const commitRating = (t: string): string | null => {
    const v = parseDecimal(t);
    if (v === null || Number.isNaN(v) || !isRating(v)) return SHARE_ERROR;
    p.apply("Изменить оценку маршрута", (d) => setRouteProps(d, p.device.id, r.id, { rating: v }));
    return null;
  };
  const busy = st.status === "busy" || st.status === "idle";
  let cost: string;
  if (busy) cost = BUSY;
  else if (n?.status === "found" && best) {
    const d = n.cost! - best.cost;
    cost = `${costText(n.cost!)} · оптимум ${costText(best.cost)}${d > 0 ? ` (+${costText(d)})` : ""}`;
  } else cost = costOf(st, n);
  let limit: string | null = null;
  if (threshold !== undefined && n?.status === "found") {
    // Efficiency on a route is its rating times C(r) over the cost of the run (decision Э7-7).
    limit = r.rating < threshold ? "оценка маршрута ниже порога: порог не пройти" : `не дороже ${decimalText(Math.floor(((r.rating * n.cost!) / threshold) * 10) / 10)} действий`;
  }
  const walk = n?.status === "found" ? n.scenes ?? [] : routeScenes(r).map((x) => x.scene);
  // Milestones per visit: the groups of the route follow the walk in order, so a scene entered twice keeps its own
  // count each time.
  const groups = routeScenes(r);
  let next = 0;
  const marksAt = walk.map((id) => {
    if (groups[next]?.scene !== id) return 0;
    next += 1;
    return groups[next - 1].milestones;
  });
  const title = (id: string) => p.device.scenes.find((x) => x.id === id)?.title ?? id;
  const color = routeColor(Math.max(0, (p.device.routes ?? []).findIndex((x) => x.id === r.id)));
  const head = (
    <>
      <FormField label="Название">
        <CommitInput value={r.title} label="Название" onCommit={commitTitle} />
      </FormField>
      <FormField label="Оценка">
        <div style={{ width: 100 }}><CommitInput value={decimalText(r.rating)} label="Оценка" onCommit={commitRating} /></div>
      </FormField>
    </>
  );
  // A route without milestones (card 10.2): how to lay it; both ways belong to the map of stage Э8.
  if (!r.milestones.length) {
    return (
      <>
        {head}
        <EmptyState
          layout="inline"
          art={<Icon name="route" size={24} />}
          title="Маршрут пока пуст"
          description="Протяните стрелку от сцены к сцене на карте, начиная со старта, — каждый переход станет вехой маршрута. Или пройдите путь сами: запись расставит вехи по вашим действиям."
          actions={<Button variant="secondary" size="s" leadingIcon={<Icon name="circle-dot" />} disabled title={MAP_LATER}>Записать прогоном</Button>}
        />
        <Text variant="caption" tone="muted">Вехи внутри сцены — поля, кнопки без перехода — ставят на её втором уровне: двойной клик по сцене на карте.</Text>
      </>
    );
  }
  return (
    <>
      {head}
      <h3 className="ou-text ou-text--heading-s">Как влияет на балл</h3>
      <dl className="tb-simed-kv">
        <dt>Потолок балла</dt><dd>{`${Math.round(r.rating * 100)} % — при идеальном прохождении`}</dd>
        <dt>Стоимость</dt><dd>{cost}</dd>
        {limit && <><dt>{`При пороге эффективности ${decimalText(threshold!)}`}</dt><dd>{limit}</dd></>}
      </dl>
      <h3 className="ou-text ou-text--heading-s">Сцены маршрута</h3>
      {walk.length ? (
        <div className="ou-list">
          {walk.map((id, i) => {
            const m = marksAt[i];
            const last = i === walk.length - 1 && n?.status === "found";
            return (
              <div key={`${id}-${i}`} className="tb-simed-routescene" role="button" tabIndex={0} onClick={() => p.onOpenScene(id)} onKeyDown={(e) => { if (e.key === "Enter") p.onOpenScene(id); }}>
                <span className="tb-simed-layer__swatch" style={{ background: color }} />
                <Text variant="body-s">{title(id)}</Text>
                <span className="ou-grow" />
                <Text variant="caption" tone="muted">{last ? "конец" : m ? `${m} ${m === 1 ? "веха" : m < 5 ? "вехи" : "вех"}` : "—"}</Text>
                <Icon name="chevron-right" size={14} />
              </div>
            );
          })}
        </div>
      ) : null}
      {p.errors.length ? (
        <div className="ou-stack ou-stack--gap-1">
          {p.errors.map((e) => <Text key={e} variant="body-s" tone="error">{e}</Text>)}
        </div>
      ) : <Text variant="body-s" tone="muted">Ошибок нет</Text>}
      <div>
        <Button variant="secondary" size="s" leadingIcon={<Icon name="circle-dot" />} disabled title={MAP_LATER}>Записать маршрут</Button>
      </div>
    </>
  );
}
