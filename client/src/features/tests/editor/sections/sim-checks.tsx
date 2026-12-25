/**
 * @module features/tests/editor/sections/sim-checks
 * @description Step П4б (PLAN_sim_test_decides.md, П4б-8, П4б-12; wireframes 4.5 and 4.9 of
 * `docs/wireframes/sim-scenario-test-editor.html`): «Проверки цели» of the «Оценка вопроса в тесте»
 * window — the weight and the criticality each goal check of the scenario is judged with IN THIS TEST.
 *
 * The checks belong to the scenario; the test only overrides them, by the check's key
 * (`goalCheckId`: its `id`, or `check-<n>` by position in a stored file). An empty weight and
 * «Как в сценарии» inherit the scenario's value. An override whose check the scenario no longer has
 * is kept and does not act; the section names it «Проверки нет в сценарии» and lets it be removed.
 *
 * The section is folded by default (wireframe 4.5): the tag says how many checks there are and whether
 * the test sets any of them.
 */

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { IconButton, Input, Select, Text } from "@skillum/ui-kit";

import type { Scenario } from "@shared/sim/contract";
import { checkTitle } from "@shared/sim/conditions";
import { goalCheckId, type SimCheckOverrides } from "@shared/sim/goal";
import { plural } from "@/features/questions/scenario/scenario-summary";
import { FoldSection } from "./section-fold";

/** One check of the scenario as the section shows it. */
interface CheckRow {
  key: string;
  title: string;
  weight: number;
  critical: boolean;
}

/** The checks of the scenario's goal, keyed. */
export function scenarioChecks(scenario: Scenario | null): CheckRow[] {
  return (scenario?.goal?.checks ?? []).map((c, i) => ({
    key: goalCheckId(c, i),
    title: checkTitle(c, scenario?.fields ?? [], scenario?.operations ?? []) || `Проверка №${i + 1}`,
    weight: c.weight ?? 1,
    critical: c.critical !== false,
  }));
}

/** A weight the author typed: positive finite; `null` — empty (inherit); `undefined` — invalid. */
function parseWeight(raw: string): number | null | undefined {
  const text = raw.trim().replace(",", ".");
  if (text === "") return null;
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** A number as the author reads it: «1», «2,5». */
const weightText = (n: number) => String(n).replace(".", ",");

type CriticalChoice = "inherit" | "yes" | "no";

/** Props of {@link SimChecksSection}. */
export interface SimChecksSectionProps {
  scenario: Scenario | null;
  /** The question's overrides in this test. */
  value: SimCheckOverrides;
  onChange: (next: SimCheckOverrides) => void;
  disabled?: boolean;
}

/** «Проверки цели» of a scenario question in this test (wireframes 4.5 and 4.9). */
export function SimChecksSection({ scenario, value, onChange, disabled }: SimChecksSectionProps) {
  const [open, setOpen] = useState(false);
  // The weight field keeps what the author typed until it parses; the override changes only then.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const rows = scenarioChecks(scenario);
  const known = new Set(rows.map((r) => r.key));
  const orphans = Object.entries(value).filter(([key]) => !known.has(key));
  const ownCount = Object.keys(value).filter((key) => known.has(key)).length;

  const setOne = (key: string, patch: { weight?: number | null; critical?: boolean | null }) => {
    const next: SimCheckOverrides = { ...value };
    const entry = { ...(next[key] ?? {}) };
    if ("weight" in patch) {
      if (patch.weight === null || patch.weight === undefined) delete entry.weight;
      else entry.weight = patch.weight;
    }
    if ("critical" in patch) {
      if (patch.critical === null || patch.critical === undefined) delete entry.critical;
      else entry.critical = patch.critical;
    }
    if (entry.weight === undefined && entry.critical === undefined) delete next[key];
    else next[key] = entry;
    onChange(next);
  };
  const remove = (key: string) => {
    const next = { ...value };
    delete next[key];
    onChange(next);
  };

  const ownWeight = (row: CheckRow) => value[row.key]?.weight ?? row.weight;
  const testTotal = rows.reduce((sum, row) => sum + ownWeight(row), 0);
  const scenarioTotal = rows.reduce((sum, row) => sum + row.weight, 0);
  const tag = ownCount > 0 || orphans.length > 0
    ? `задано в тесте: ${ownCount + orphans.length}`
    : `${plural(rows.length, ["проверка", "проверки", "проверок"])} · как в сценарии`;

  return (
    <FoldSection open={open} onToggle={() => setOpen((v) => !v)} name="Проверки цели" tag={tag} testId="qscoring-checks">
      <table className="tb-table tb-qscoring__checks" aria-label="Проверки цели в этом тесте">
        <thead>
          <tr>
            <th>Проверка</th>
            <th>Критичная</th>
            <th>Вес</th>
            <th aria-label="Действия" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const own = value[row.key];
            const critical: CriticalChoice = own?.critical === true ? "yes" : own?.critical === false ? "no" : "inherit";
            const draft = drafts[row.key];
            const shown = draft ?? (typeof own?.weight === "number" ? weightText(own.weight) : "");
            const overridden = own !== undefined;
            return (
              <tr key={row.key} className={overridden ? "tb-qscoring__row--override" : undefined} data-testid={`qscoring-check-${row.key}`}>
                <td>{row.title}</td>
                <td>
                  <Select
                    size="s"
                    value={critical}
                    aria-label={`Критичная: ${row.title}`}
                    disabled={disabled}
                    options={[
                      { value: "inherit", label: `Как в сценарии: ${row.critical ? "да" : "нет"}` },
                      { value: "yes", label: "Да" },
                      { value: "no", label: "Нет" },
                    ]}
                    onChange={(next) => setOne(row.key, { critical: next === "inherit" ? null : next === "yes" })}
                    data-testid={`qscoring-check-${row.key}-critical`}
                  />
                </td>
                <td>
                  <Input
                    size="s"
                    inputMode="decimal"
                    value={shown}
                    placeholder={weightText(row.weight)}
                    aria-label={`Вес проверки «${row.title}»`}
                    tone={draft !== undefined && parseWeight(draft) === undefined ? "error" : undefined}
                    disabled={disabled}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const parsed = parseWeight(raw);
                      if (parsed === undefined) {
                        setDrafts((d) => ({ ...d, [row.key]: raw }));
                        return;
                      }
                      setDrafts((d) => {
                        const rest = { ...d };
                        delete rest[row.key];
                        return rest;
                      });
                      setOne(row.key, { weight: parsed });
                    }}
                    data-testid={`qscoring-check-${row.key}-weight`}
                  />
                </td>
                <td />
              </tr>
            );
          })}
          {orphans.map(([key, entry]) => (
            <tr key={key} data-testid={`qscoring-check-orphan-${key}`}>
              <td>
                <Text as="span" variant="body-s" tone="muted">
                  Проверки нет в сценарии · задано в тесте: {[
                    typeof entry.weight === "number" ? `вес ${weightText(entry.weight)}` : "",
                    entry.critical === true ? "критичная" : entry.critical === false ? "некритичная" : "",
                  ].filter(Boolean).join(", ")}
                </Text>
              </td>
              <td>—</td>
              <td>—</td>
              <td>
                <div className="tb-qscoring__actions">
                  <IconButton
                    icon={<Trash2 width={14} height={14} aria-hidden="true" />}
                    aria-label="Удалить настройку проверки, которой нет в сценарии"
                    variant="ghost"
                    size="s"
                    disabled={disabled}
                    onClick={() => remove(key)}
                    data-testid={`qscoring-check-orphan-${key}-remove`}
                  />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Text as="p" variant="body-s" tone="muted">
        Пусто — как в сценарии. Вес входит в долю цели и в ось «Результат»: в этом тесте вес всех проверок{" "}
        {weightText(testTotal)}, в сценарии — {weightText(scenarioTotal)}. Не пройдена критичная проверка — провал; не
        пройдены только некритичные — частичное выполнение.
      </Text>
    </FoldSection>
  );
}
