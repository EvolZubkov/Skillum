/**
 * @module features/sim-editor/window/statusbar
 * @description The bottom of the editor window: the problems panel when it is open, and the status bar
 * (subsection 5.3 «Строка состояния», decisions 90, 102) — the counters of errors and warnings, only
 * when there are some, which open the problems panel; the save and publication state; at the right end
 * the kind of the scenario, the device and the number of scenes.
 */
import type { ReactNode } from "react";
import { Button, IconButton, Separator, Text } from "@skillum/ui-kit";
import { Icon } from "./icons";
import type { SaveStatus } from "./save-status";

/**
 * The Russian plural of «ошибка»: 1 ошибка, 2–4 ошибки, 5–20 ошибок.
 *
 * @param n - The count.
 * @returns The word.
 */
export function errWord(n: number): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return "ошибка";
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return "ошибки";
  return "ошибок";
}

/**
 * The Russian plural of «сцена»: 1 сцена, 2–4 сцены, 5–20 сцен.
 *
 * @param n - The count.
 * @returns The count with the word.
 */
export function scenesWord(n: number): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return `${n} сцена`;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return `${n} сцены`;
  return `${n} сцен`;
}

/**
 * The right end of the status bar: «Монитор WUXGA · 4 сцены», «… · сцен нет»; a scenario without a goal leads with
 * «Без цели» — a test can only observe its run (step П4б, decision П4б-13).
 *
 * @param hasGoal - Whether the scenario has a goal.
 * @param device - The device of the selection.
 * @param scenes - Scenes of that device.
 * @returns The line.
 */
export function scenarioSummary(hasGoal: boolean, device: string, scenes: number): string {
  return [...(hasGoal ? [] : ["Без цели"]), device, scenes ? scenesWord(scenes) : "сцен нет"].join(" · ");
}

/** Props of {@link Dock}. */
export interface DockProps {
  errors: number;
  warnings: number;
  save: SaveStatus;
  summary: string;
  /** The problems panel, when it is open. */
  checks: ReactNode | null;
  onOpenChecks: () => void;
  onCloseChecks: () => void;
}

/** The problems panel and the status bar. */
export function Dock(p: DockProps) {
  const counters = p.errors > 0 || p.warnings > 0;
  return (
    <div className="tb-simed-dock">
      {p.checks && (
        <section className="tb-simed-problems" aria-label="Проверки">
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
            <Text variant="body-s" weight="semibold">Проверки</Text>
            <span className="ou-grow" />
            <IconButton icon={<Icon name="x" size={14} />} aria-label="Закрыть панель" title="Закрыть панель" size="s" onClick={p.onCloseChecks} />
          </div>
          <div className="tb-simed-docklist">{p.checks}</div>
        </section>
      )}
      <footer className="tb-simed-statusbar" role="status" aria-label="Строка состояния">
        {p.errors > 0 && (
          <Button variant="ghost" size="s" leadingIcon={<Icon name="circle-x" size={14} />} onClick={p.onOpenChecks}>
            {`${p.errors} ${errWord(p.errors)}`}
          </Button>
        )}
        {p.warnings > 0 && (
          <Button variant="ghost" size="s" leadingIcon={<Icon name="triangle-alert" size={14} />} onClick={p.onOpenChecks}>
            {`${p.warnings} предупр.`}
          </Button>
        )}
        {counters && <Separator orientation="vertical" decorative={false} />}
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Icon name={p.save.icon} />
          <Text variant="body-s" tone="muted">{p.save.text}</Text>
        </div>
        <span className="ou-grow" />
        <Text variant="body-s" tone="muted" truncate>{p.summary}</Text>
      </footer>
    </div>
  );
}
