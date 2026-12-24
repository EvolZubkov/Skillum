/**
 * @module features/sim-editor/inspector/route-panels
 * @description The properties of «Маршруты» and of one route (step Р2; cards 10.1, 10.2, 10.3, 10.27; decisions 82,
 * Э7-1, Э7-7, Э7-8). «Маршруты» of a device: the best path to the goal, the table comparing the routes — rating,
 * milestones, cost — and «Оценка, если путь не совпал с маршрутами»; without routes, what a route is and «Новый
 * маршрут». A route: its name and rating, how it counts in the score, the scenes of its walk and its errors. The costs
 * come from the Web Worker of the window: while it computes, the numbers read «Считается…».
 *
 * Stage Э8 (PLAN_sim_e8_map.md; cards 10.7, 10.16, 10.17, 11.6) adds the properties of one milestone — a transition of
 * the map, a milestone inside a scene or the entry — and «Записать прогоном» / «Записать маршрут». On the second level of
 * the map the route shows «Вехи в сцене» (card 10.14, finding 7 of the Э8 acceptance): the milestones of the open scene.
 */
import { Button, DataGrid, EmptyState, FormField, Select, Text, Tooltip, type DataGridColumn } from "@skillum/ui-kit";
import type { Milestone, Route, Scenario, Variant } from "@shared/sim/contract";
import { addEntryMilestone, entryCount, milestoneTitle, removeMilestone, routeLines, routeWalk, setMilestoneVia } from "../document/route-edit";
import type { Selection } from "../document/selection";
import { setSettings } from "../document/scenario-props";
import { isRating, setRouteProps } from "../document/routes";
import { routeColor } from "../tree/tree-model";
import type { OptimumState } from "../routes/use-optimum";
import type { RouteNumbers } from "../routes/optimum-calc";
import { CommitInput } from "./fields";
import { decimalText, parseDecimal, SHARE_ERROR } from "./cost-fields";
import type { ApplyEdit } from "./object-panels";
import { Icon } from "../window/icons";
import { milestoneScroll, optimumScrollText } from "../map/milestone-scroll";

/** What is said while the numbers are computed. */
const BUSY = "Считается…";

/** What waits for the next step of stage Э8: an own condition of a milestone (decision Э8-8). */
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
  /** «Записать прогоном» / «Записать маршрут» (card 11.6). */
  onRecord?: () => void;
  /** Why the route cannot be recorded now: the button stands disabled with it as its hint. */
  recordHint?: string | null;
  /** An arrow of the route is being laid on the map: what it waits for (card 10.28). */
  hint?: string | null;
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
  // One row per visit, in the order of the walk (finding 3 of the Э8 acceptance).
  const walk = routeWalk(p.scenario, p.device.id, r, n?.status === "found" && n.scenes ? { scenes: n.scenes, steps: n.steps ?? [] } : undefined);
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
  // An arrow being laid (card 10.28): the route stays here with what the arrow waits for.
  if (p.hint) {
    return (
      <>
        {head}
        <Text variant="body-s" tone="muted">{p.hint}</Text>
      </>
    );
  }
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
          actions={<Button variant="secondary" size="s" leadingIcon={<Icon name="circle-dot" />} disabled={!p.onRecord || !!p.recordHint} title={p.recordHint ?? undefined} onClick={p.onRecord}>Записать прогоном</Button>}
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
          {walk.map((row, i) => {
            const id = row.scene;
            const m = row.milestones;
            const count = m ? `${m} ${m === 1 ? "веха" : m < 5 ? "вехи" : "вех"}` : i === walk.length - 1 ? "конец" : "—";
            return (
              <div key={`${id}-${i}`} className="tb-simed-routescene" role="button" tabIndex={0} onClick={() => p.onOpenScene(id)} onKeyDown={(e) => { if (e.key === "Enter") p.onOpenScene(id); }}>
                <span className="tb-simed-layer__swatch" style={{ background: color }} />
                <Text variant="body-s">{title(id)}</Text>
                <span className="ou-grow" />
                <Text variant="caption" tone="muted">{row.exit ? row.exit.label : count}</Text>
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
        <Button variant="secondary" size="s" leadingIcon={<Icon name="circle-dot" />} disabled={!p.onRecord || !!p.recordHint} title={p.recordHint ?? undefined} onClick={p.onRecord}>Записать маршрут</Button>
      </div>
    </>
  );
}

/** Props of {@link SceneMilestones}. */
export interface SceneMilestonesProps {
  scenario: Scenario;
  device: Variant;
  route: Route;
  /** The scene open on the second level of the map. */
  scene: string;
  onSelect: (sel: Selection) => void;
}

/**
 * What a milestone inside a scene is, in the words of card 10.14.
 *
 * @param m - The milestone.
 * @returns «ввод в поле», «клик», «сочетание клавиш», «пункт меню» or «вход в сцену».
 */
function milestoneKind(m: Milestone): string {
  const on = m.on;
  if (on === "enter") return "вход в сцену";
  if ("field" in on) return "ввод в поле";
  if ("zone" in on) return "клик";
  if ("key" in on) return "сочетание клавиш";
  return "пункт меню";
}

/**
 * «Вехи в сцене» of a route on the second level of the map (card 10.14): the milestones of the scene with their kind;
 * a row selects its milestone, Esc on the map comes back here.
 *
 * @param p - The route, the scene and the selection.
 * @returns The panel.
 */
export function SceneMilestones(p: SceneMilestonesProps) {
  const { scenario, device, route } = p;
  const color = routeColor(Math.max(0, (device.routes ?? []).findIndex((x) => x.id === route.id)));
  const sc = device.scenes.find((x) => x.id === p.scene);
  const mine = route.milestones.filter((m) => m.scene === p.scene);
  const ids = new Set([...mine.map((m) => m.id), `in:${p.scene}`, `out:${p.scene}`]);
  const ordered = (route.links ?? []).some((l) => ids.has(l.from) && ids.has(l.to));
  return (
    <div className="ou-formgroup ou-formgroup--one">
      <div>
        <Text variant="caption" tone="muted">{`Маршрут «${route.title}»`}</Text>
        <h2 className="ou-text ou-text--heading-m">{sc?.title ?? p.scene}</h2>
      </div>
      <h3 className="ou-text ou-text--heading-s">Вехи в сцене</h3>
      {mine.length ? (
        <div className="ou-stack ou-stack--gap-0">
          {mine.map((m) => (
            <div
              key={m.id}
              className="tb-simed-routescene"
              role="button"
              tabIndex={0}
              onClick={() => p.onSelect({ kind: "milestone", device: device.id, route: route.id, milestone: m.id })}
              onKeyDown={(e) => { if (e.key === "Enter") p.onSelect({ kind: "milestone", device: device.id, route: route.id, milestone: m.id }); }}
            >
              <span style={{ display: "inline-flex", color }}><Icon name="flag" size={14} /></span>
              <Text variant="body-s">{m.on === "enter" ? "Вход в сцену" : milestoneTitle(scenario, device, m)}</Text>
              <span className="ou-grow" />
              <Text variant="caption" tone="muted">{milestoneKind(m)}</Text>
            </div>
          ))}
        </div>
      ) : (
        <Text variant="body-s" tone="muted">Вех в этой сцене нет: клик по зоне, полю или кружку входа ставит веху.</Text>
      )}
      <Text variant="caption" tone="muted">
        {ordered
          ? "Вехи ставятся маршруту, выделенному в дереве. Стрелки задают порядок; веха без стрелок засчитывается в любой момент."
          : "Вехи ставятся маршруту, выделенному в дереве. Стрелок нет — вехи засчитываются в любом порядке."}
      </Text>
    </div>
  );
}

/**
 * How many milestones a route has in a scene, in words: «3 вехи», «5 вех и провал», «вех нет».
 *
 * @param n - The milestones in the scene.
 * @param traps - The traps of the route in the scene.
 * @returns The words.
 */
export function sceneMarksText(n: number, traps: number): string {
  const ms = n === 0 ? "вех нет" : `${n} ${plural(n, "веха", "вехи", "вех")}`;
  if (!traps) return ms;
  return `${ms} и ${traps === 1 ? "провал" : `${traps} ${plural(traps, "провал", "провала", "провалов")}`}`;
}

/**
 * The Russian plural form of a count.
 *
 * @param n - The count.
 * @param one - The form for 1, 21…
 * @param few - The form for 2–4, 22–24…
 * @param many - The form for 5–20, 25…
 * @returns The form.
 */
function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const h = n % 100;
  if (d === 1 && h !== 11) return one;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return few;
  return many;
}

/** Props of {@link SceneRoutes}. */
export interface SceneRoutesProps {
  scenario: Scenario;
  device: Variant;
  /** The scene open on the second level of the map. */
  scene: string;
  /** The routes the layers of the map show. */
  shown: string[];
  onSelect: (sel: Selection) => void;
}

/**
 * «Вехи маршрутов в сцене» on the second level of the map without a route selected (card 10.23): a row per route the
 * layers show — its colour, title and how many milestones it has here; a row opens «Вехи в сцене» of its route.
 *
 * @param p - The scene, the routes shown and the selection.
 * @returns The panel.
 */
export function SceneRoutes(p: SceneRoutesProps) {
  const { device } = p;
  const routes = device.routes ?? [];
  const sc = device.scenes.find((x) => x.id === p.scene);
  const shown = routes.filter((r) => p.shown.includes(r.id));
  const open = (route: string) => p.onSelect({ kind: "route", device: device.id, route });
  return (
    <div className="ou-formgroup ou-formgroup--one">
      <div>
        <Text variant="caption" tone="muted">{`Карта › ${sc?.title ?? p.scene}`}</Text>
        <h2 className="ou-text ou-text--heading-m">Вехи маршрутов в сцене</h2>
      </div>
      {shown.length ? (
        <div className="ou-stack ou-stack--gap-0">
          {shown.map((r) => (
            <div
              key={r.id}
              className="tb-simed-routescene"
              role="button"
              tabIndex={0}
              aria-label={`Маршрут «${r.title}»`}
              onClick={() => open(r.id)}
              onKeyDown={(e) => { if (e.key === "Enter") open(r.id); }}
            >
              <span className="tb-simed-layer__swatch" style={{ background: routeColor(routes.indexOf(r)) }} />
              <Text variant="body-s">{r.title}</Text>
              <span className="ou-grow" />
              <Text variant="caption" tone="muted">
                {sceneMarksText(r.milestones.filter((m) => m.scene === p.scene).length, (r.traps ?? []).filter((t) => t.scene === p.scene).length)}
              </Text>
              <Icon name="chevron-right" size={14} />
            </div>
          ))}
        </div>
      ) : (
        <Text variant="body-s" tone="muted">
          {routes.length ? "Маршруты скрыты слоями карты: включите их на панели инструментов." : "У устройства нет маршрутов: «+» у «Маршрутов» в дереве."}
        </Text>
      )}
      <Text variant="caption" tone="muted">Клик по зоне или полю ставит веху: сначала редактор спросит, для какого маршрута.</Text>
    </div>
  );
}

/** Props of {@link MilestonePanel}. */
export interface MilestonePanelProps {
  scenario: Scenario;
  device: Variant;
  route: Route;
  milestone: Milestone;
  apply: ApplyEdit;
  onSelect: (sel: Selection) => void;
}

/** The ways a milestone can be counted, by its kind (card 10.17). */
const VIA_ACTION = [{ value: "", label: "Любым способом" }, { value: "pointer", label: "Мышью" }, { value: "keyboard", label: "Клавиатурой" }];
const VIA_FIELD = [{ value: "", label: "Любым способом" }, { value: "type", label: "Набором" }, { value: "paste", label: "Вставкой" }];

/**
 * The properties of one milestone of a route (cards 10.7, 10.16, 10.17; decisions 98, 116): what it is, where, how it
 * is counted, what comes before and after it; «Убрать из маршрута» — Delete does the same. A milestone on a zone inside
 * a scrolling element (card 18.14) also says where it lies — inside the scroll of the list — and what the optimum pays
 * to scroll straight to it.
 *
 * @param p - The route, the milestone and the actions.
 * @returns The panel.
 */
export function MilestonePanel(p: MilestonePanelProps) {
  const { scenario, device, route, milestone: m } = p;
  const scene = device.scenes.find((x) => x.id === m.scene);
  const sceneTitle = (id: string) => device.scenes.find((x) => x.id === id)?.title ?? id;
  const name = milestoneTitle(scenario, device, m);
  const color = routeColor(Math.max(0, (device.routes ?? []).findIndex((x) => x.id === route.id)));
  const lines = routeLines(scenario, device.id, route).filter((l) => l.milestone === m.id);
  const on = m.on;
  const kind = on === "enter" ? "enter" : "field" in on ? "field" : lines.length ? "transition" : "action";
  const nameOf = (id: string) => {
    if (id.startsWith("in:")) return `вход на сцену «${sceneTitle(id.slice(3))}»`;
    if (id.startsWith("out:")) return `конец сцены «${sceneTitle(id.slice(4))}»`;
    const x = route.milestones.find((y) => y.id === id);
    return x ? milestoneTitle(scenario, device, x) : id;
  };
  const before = (route.links ?? []).filter((l) => l.to === m.id).map((l) => nameOf(l.from));
  const after = (route.links ?? []).filter((l) => l.from === m.id).map((l) => nameOf(l.to));
  const heading = { transition: "Переход маршрута", enter: "Веха входа на сцену", field: "Веха поля", action: "Веха маршрута" }[kind];
  const counted = {
    transition: `Засчитан, когда участник сделал «${name}»`,
    enter: "Засчитана, когда участник попал на сцену",
    field: "Засчитана, если значение поля верно по его правилам",
    action: `Засчитана, когда участник сделал «${name}»`,
  }[kind];
  const scroll = milestoneScroll(scenario, scene, on);
  const event = on === "enter" ? "enter" : "zone" in on ? `zone:${on.zone}` : "key" in on ? `key:${on.key}` : "field" in on ? `field:${on.field}` : null;
  const remove = () => {
    p.apply("Убрать веху из маршрута", (d) => removeMilestone(d, device.id, route.id, m.id));
    p.onSelect({ kind: "route", device: device.id, route: route.id });
  };
  return (
    <div className="ou-formgroup ou-formgroup--one">
      <h2 className="ou-text ou-text--heading-s">{heading}</h2>
      <dl className="tb-simed-kv">
        <dt>Маршрут</dt>
        <dd>
          <span className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
            <span className="tb-simed-layer__swatch" style={{ background: color }} />
            {route.title}
          </span>
        </dd>
        {lines.length > 0 && <><dt>Переход</dt><dd>{lines.map((l) => `${sceneTitle(l.from)} → ${sceneTitle(l.to)}`).join(", ")}</dd></>}
        {scene && <><dt>Сцена</dt><dd>{scene.title ?? scene.id}</dd></>}
        {kind !== "enter" && <><dt>{kind === "field" ? "Поле" : "Действие"}</dt><dd>{name}</dd></>}
        <dt>Когда</dt><dd>{counted}</dd>
        {before.length > 0 && <><dt>После</dt><dd>{before.join(", ")}</dd></>}
        {after.length > 0 && <><dt>Дальше</dt><dd>{after.join(", ")}</dd></>}
        {scroll && (
          <>
            <dt>Где</dt><dd>{`Зона внутри прокрутки «${scroll.el.id}»`}</dd>
            <dt>Цена в оптимуме</dt><dd>{optimumScrollText(scenario, scroll)}</dd>
          </>
        )}
      </dl>
      {scroll && (
        <Text variant="caption" tone="muted">
          Рамка на карте прокручивается к вехе, когда её выделяют. Колесо над рамкой и полоса листают панораму, вехи других
          строк видны при прокрутке
        </Text>
      )}
      {kind !== "enter" && (
        <FormField label="Способ">
          <Select<string>
            aria-label="Способ"
            size="s"
            options={kind === "field" ? VIA_FIELD : VIA_ACTION}
            value={m.via ?? ""}
            onChange={(v) => p.apply("Способ вехи", (d) => setMilestoneVia(d, device.id, route.id, m.id, (v || undefined) as Milestone["via"]))}
          />
        </FormField>
      )}
      {kind === "enter" && m.scene && (
        <div className="ou-stack ou-stack--gap-1">
          <Text variant="caption" tone="muted">
            {entryCount(route, m.scene) > 1
              ? `У маршрута ${entryCount(route, m.scene)} вехи входа в эту сцену. Каждая засчитывается один раз, по порядку входов; порядок задают стрелки.`
              : "Каждая веха засчитывается один раз. Чтобы маршрут вернулся на сцену, нужна вторая веха входа."}
          </Text>
          <div>
            <Button
              variant="ghost"
              size="s"
              leadingIcon={<Icon name="plus" />}
              onClick={() => {
                const next = addEntryMilestone(scenario, device.id, route.id, m.scene!);
                if (!next) return;
                p.apply("Ещё веха входа", (d) => addEntryMilestone(d, device.id, route.id, m.scene!)?.scenario ?? null);
                p.onSelect({ kind: "milestone", device: device.id, route: route.id, milestone: next.id });
              }}
            >
              Ещё веха входа
            </Button>
          </div>
        </div>
      )}
      <div className="ou-stack ou-stack--gap-1">
        {kind === "field" && "field" in (on as object) && (
          <div><Button variant="ghost" size="s" leadingIcon={<Icon name="text-cursor-input" />} onClick={() => p.onSelect({ kind: "field", field: (on as { field: string }).field })}>Изменить правила поля</Button></div>
        )}
        {kind === "field" && <div><Button variant="ghost" size="s" disabled title={MAP_LATER}>Своё условие засчитывания</Button></div>}
        {event && m.scene && kind !== "field" && on !== "enter" && (
          <div>
            <Button variant="ghost" size="s" leadingIcon={<Icon name="zap" />} onClick={() => p.onSelect({ kind: "event", device: device.id, scene: m.scene!, event })}>
              {`Реакции «${name}»`}
            </Button>
          </div>
        )}
        <div><Button variant="secondary" size="s" leadingIcon={<Icon name="trash-2" />} onClick={remove}>Убрать из маршрута</Button></div>
      </div>
      <Text variant="caption" tone="muted">Delete убирает веху и её стрелки из маршрута; зона и её реакции остаются.</Text>
    </div>
  );
}
