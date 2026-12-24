/**
 * @module features/sim-editor/console/route-panel
 * @description The properties of a route shown over the graph of a console (stage К2, PLAN_sim_console_k2.md,
 * task 10; card 17.14): «Вехи по порядку» — the numbered milestones on the console with where they stand, each with
 * «Убрать веху»; «Цель проверяет атрибуты» — the goal checks that read the system, each opening its check; the caption
 * and «Оценка маршрута». A click on a milestone opens its properties and condition (task 13.3, card 17.23); a milestone
 * with a condition carries a mark.
 */
import { FormField, IconButton, Text } from "@skillum/ui-kit";
import type { ConsoleDef, Route, Scenario } from "@shared/sim/contract";
import { isRating, setRouteProps } from "../document/routes";
import type { Selection } from "../document/selection";
import { CommitInput } from "../inspector/fields";
import { decimalText, parseDecimal, SHARE_ERROR } from "../inspector/cost-fields";
import { Icon } from "../window/icons";
import { ROUTE_CAPTION, ROUTE_GOAL_HINT, ROUTE_MS_HINT, routeRows, systemChecks } from "./route-model";

/** Props of {@link ConsoleRoutePanel}. */
export interface ConsoleRoutePanelProps {
  scenario: Scenario;
  console: ConsoleDef;
  device: string;
  route: Route;
  apply: (label: string, run: (s: Scenario) => Scenario | null) => void;
  /** «Убрать веху»: the same click as on the graph. */
  onToggle: (mode: string | undefined, command: string) => void;
  onSelect: (sel: Selection) => void;
  /** A milestone opened: its properties and condition (card 17.23). */
  onOpen: (milestone: string) => void;
}

/**
 * The route over the graph.
 *
 * @param p - The route, the console and what edits them.
 * @returns The panel.
 */
export function ConsoleRoutePanel(p: ConsoleRoutePanelProps) {
  const rows = routeRows(p.scenario, p.console, p.route);
  const checks = systemChecks(p.scenario);
  const commitRating = (t: string): string | null => {
    const v = parseDecimal(t);
    if (v === null || Number.isNaN(v) || !isRating(v)) return SHARE_ERROR;
    p.apply("Изменить оценку маршрута", (d) => setRouteProps(d, p.device, p.route.id, { rating: v }));
    return null;
  };
  return (
    <div className="ou-formgroup ou-formgroup--one">
      <div className="ou-stack ou-stack--gap-1">
        <Text variant="caption" tone="muted">Маршруты</Text>
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <span className="tb-simed-phead__ico" role="img" aria-hidden="true"><Icon name="route" size={20} /></span>
          <h2 className="ou-text ou-text--heading-s">{p.route.title}</h2>
        </div>
      </div>
      <FormField label="Вехи по порядку" hint={ROUTE_MS_HINT}>
        <div className="ou-stack ou-stack--gap-0" aria-label="Вехи по порядку">
          {rows.length === 0 && <Text variant="body-s" tone="muted">Вех на графе нет</Text>}
          {rows.map((r) => (
            <div
              key={r.milestone}
              className="tb-simed-routescene"
              role="button"
              tabIndex={0}
              aria-label={`Веха ${r.n}: ${r.text}`}
              onClick={() => p.onOpen(r.milestone)}
              onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) p.onOpen(r.milestone); }}
            >
              <span className="tb-simed-cgraph__ms">{r.n}</span>
              <span className="tb-simed-mono tb-simed-nowrap">{r.text}</span>
              {r.conditional && <span role="img" aria-label="С условием" title="С условием" style={{ display: "inline-flex" }}><Icon name="split" size={12} /></span>}
              <span className="ou-grow" />
              <Text variant="caption" tone="muted">{r.where}</Text>
              <IconButton size="xs" icon={<Icon name="x" size={14} />} aria-label={`Убрать веху ${r.n}`} title="Убрать веху" onClick={(e) => { e.stopPropagation(); p.onToggle(r.mode, r.command); }} />
            </div>
          ))}
        </div>
      </FormField>
      <FormField label="Цель проверяет атрибуты" hint={ROUTE_GOAL_HINT}>
        <div className="ou-stack ou-stack--gap-0">
          {checks.length === 0 && <Text variant="body-s" tone="muted">Проверок атрибутов и режима в цели нет</Text>}
          {checks.map((c) => (
            <div
              key={c.index}
              className="tb-simed-routescene"
              role="button"
              tabIndex={0}
              onClick={() => p.onSelect({ kind: "goalCheck", index: c.index })}
              onKeyDown={(e) => { if (e.key === "Enter") p.onSelect({ kind: "goalCheck", index: c.index }); }}
            >
              <Icon name="circle-check" size={14} />
              <Text variant="body-s">{c.title}</Text>
              <span className="ou-grow" />
              <Icon name="chevron-right" size={14} />
            </div>
          ))}
        </div>
      </FormField>
      <Text variant="caption" tone="muted">{ROUTE_CAPTION}</Text>
      <FormField label="Оценка маршрута">
        <div style={{ width: 100 }}><CommitInput value={decimalText(p.route.rating)} label="Оценка маршрута" onCommit={commitRating} /></div>
      </FormField>
    </div>
  );
}
