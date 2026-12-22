/**
 * @module features/sim-editor/console/milestone-panel
 * @description The properties of one milestone of a route over the graph of a console (stage К2, task 13.3; card 17.23):
 * «Где» — the arrow or the command on the spot it stands on, with «Открыть переход»; «Засчитана, если» — its condition,
 * the same kinds a command of the graph offers (a flag, the value of an argument, the line, the mode of the console,
 * fields and attributes); the caption and «Убрать веху». Without a condition the milestone counts on any parsed line of
 * its command. A milestone condition is a goal-shaped one (exchange-format.md, section 7): its conditions join as
 * «Все условия» or «Любое условие», with no «не».
 *
 * The path of the panel and Esc go back to the route.
 */
import { useEffect } from "react";
import { Button, FormField, IconButton, SegmentedControl, Select, Text } from "@skillum/ui-kit";
import type { ConditionAtom, ConsoleDef, Route, Scenario } from "@shared/sim/contract";
import { atomsOf, type GoalJoin } from "../document/conditions";
import { isAttribute } from "../document/consoles";
import type { Selection } from "../document/selection";
import { RowParams } from "../reactions/condition-rows";
import { atomKind, atomKinds, newAtom, type AtomKind, type ConsoleCmdRef } from "../reactions/reactions-model";
import { Icon } from "../window/icons";
import { MS_CAPTION, MS_WHEN_HINT, MS_WHERE_HINT, routeRows, setMilestoneWhen } from "./route-model";

/** Props of {@link ConsoleMilestonePanel}. */
export interface ConsoleMilestonePanelProps {
  scenario: Scenario;
  console: ConsoleDef;
  device: string;
  route: Route;
  /** The milestone shown. */
  milestone: string;
  apply: (label: string, run: (s: Scenario) => Scenario | null, merge?: string) => void;
  /** Back to the route: the path of the panel, Esc, a removed milestone. */
  onBack: () => void;
  /** «Убрать веху»: the same click as on the graph. */
  onToggle: (mode: string | undefined, command: string) => void;
  onSelect: (sel: Selection) => void;
}

/**
 * The milestone over the graph.
 *
 * @param p - The milestone, its route and console, and what edits them.
 * @returns The panel, or nothing when the milestone is gone.
 */
export function ConsoleMilestonePanel(p: ConsoleMilestonePanelProps) {
  const { scenario: s, console: c } = p;
  const row = routeRows(s, c, p.route).find((r) => r.milestone === p.milestone);
  const ms = p.route.milestones.find((m) => m.id === p.milestone);
  const { onBack } = p;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A list or a field of the panel takes Esc first.
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("input, textarea, [role=listbox], [role=dialog]")) return;
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);
  if (!row || !ms) return null;

  const { atoms, join } = atomsOf(ms.when);
  const cmd: ConsoleCmdRef = { console: c.id, command: row.command, ...(row.mode !== undefined ? { mode: row.mode } : {}) };
  const attrOf = (id: string) => isAttribute(s, id);
  const write = (next: ConditionAtom[], j: GoalJoin, label: string, merge?: string) =>
    p.apply(label, (d) => setMilestoneWhen(d, p.device, p.route.id, p.milestone, next, j), merge);
  const setAtom = (i: number, a: ConditionAtom, label: string, merge?: string) => write(atoms.map((x, k) => (k === i ? a : x)), join, label, merge);
  const kinds = (cur?: AtomKind) => atomKinds(false, cur, "console");
  const first = kinds().map((k) => newAtom(s, undefined, k.kind, undefined, cmd)).find((a) => a !== null) ?? null;
  const arrow = row.to !== undefined;
  const open = () => p.onSelect({ kind: "consoleScope", console: c.id, ...(row.mode !== undefined ? { mode: row.mode } : {}), command: row.command, ...(arrow ? { to: row.to } : {}) });

  return (
    <div className="ou-formgroup ou-formgroup--one">
      <div className="ou-stack ou-stack--gap-1">
        <span
          role="button"
          tabIndex={0}
          title="К маршруту (Esc)"
          className="tb-simed-routescene"
          style={{ padding: 0 }}
          onClick={onBack}
          onKeyDown={(e) => { if (e.key === "Enter") onBack(); }}
        >
          <Text variant="caption" tone="muted">{`Маршрут «${p.route.title}» › Веха ${row.n}`}</Text>
        </span>
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <span className="tb-simed-cgraph__ms">{row.n}</span>
          <h2 className="ou-text ou-text--heading-s"><span className="tb-simed-mono">{row.text}</span></h2>
        </div>
      </div>
      <FormField label="Где" hint={MS_WHERE_HINT}>
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
          <Text variant="body-s">{arrow ? `Переход «${row.where}»` : `Команда на месте ${row.where}`}</Text>
          <span className="ou-grow" />
          <Button variant="ghost" size="s" leadingIcon={<Icon name="arrow-right" />} onClick={open}>
            {arrow ? "Открыть переход" : "Открыть команду"}
          </Button>
        </div>
      </FormField>
      <FormField label="Засчитана, если" hint={MS_WHEN_HINT}>
        <div className="ou-stack ou-stack--gap-1 ou-stack--full">
          {atoms.length > 1 && (
            <SegmentedControl
              size="s"
              stretch
              aria-label="Как объединять условия"
              value={join}
              items={[{ value: "all", label: "Все условия" }, { value: "any", label: "Любое условие" }]}
              onChange={(v: string) => write(atoms, v as GoalJoin, "Изменить условие вехи")}
            />
          )}
          {atoms.length > 0 && (
            <div className="tb-simed-sw__terms">
              {atoms.map((a, i) => {
                const kind = atomKind(a, attrOf);
                return (
                  <div key={i} className="tb-simed-sw__row">
                    <div className="tb-simed-sw__rowhead">
                      <div className="tb-simed-sw__kind">
                        <Select
                          size="s"
                          fullWidth
                          aria-label="Что проверяем"
                          value={kind}
                          options={kinds(kind).map((k) => ({ value: k.kind, label: k.title, disabled: k.kind !== kind && !newAtom(s, undefined, k.kind, undefined, cmd) }))}
                          onChange={(v) => {
                            const next = newAtom(s, undefined, v as AtomKind, undefined, cmd);
                            if (next) setAtom(i, next, "Изменить условие вехи");
                          }}
                        />
                      </div>
                      <IconButton
                        icon={<Icon name="x" size={14} />}
                        aria-label="Убрать из условия"
                        title="Убрать из условия"
                        size="xs"
                        onClick={() => write(atoms.filter((_, k) => k !== i), join, "Убрать условие вехи")}
                      />
                    </div>
                    <div className="tb-simed-sw__params">
                      <RowParams
                        scenario={s}
                        atom={a}
                        cmd={cmd}
                        mergeKey={`ms:${p.milestone}:${i}`}
                        onAtom={(next, label, merge) => setAtom(i, next, label, merge)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div>
            <Button
              variant="ghost"
              size="s"
              leadingIcon={<Icon name="plus" />}
              disabled={!first}
              onClick={() => { if (first) write([...atoms, first], join, "Добавить условие вехи"); }}
            >
              Добавить условие
            </Button>
          </div>
        </div>
      </FormField>
      <Text variant="caption" tone="muted">{MS_CAPTION}</Text>
      <div>
        <Button
          variant="ghost"
          size="s"
          leadingIcon={<Icon name="trash-2" />}
          onClick={() => { p.onToggle(row.mode, row.command); onBack(); }}
        >
          Убрать веху
        </Button>
      </div>
    </div>
  );
}
