/**
 * @module features/questions/scenario/sim-rules-dialog
 * @description «Сценарий в ИС» в обычном разделе (техдолг №5): окно правил, которое открывает
 * «Пройти» на обложке вопроса-сценария (эскиз sim-scenario-learner.html, состояние section-rules).
 *
 * Текст правил собирает общий `simRules` — тот же, что печатает окно в пакете: лимит времени,
 * ненулевые штрафы, подсказки и досрочный выход, и ничего сверх того, что правда для этого
 * сценария в этом тесте. «Старт» сам просит полный экран: браузер даёт его только из клика.
 *
 * Шаг П4в (П4в-9, П4в-11): окно рисует ШАБЛОН теста — его макет `sim.dialog` через общий
 * `renderScreenInto`, в теневом корне с CSS шаблона, как пакет рисует его в своём документе. Шаблон без
 * макета получает встроенное окно ядра (`renderSimRulesDialog`) — ту же разметку, что у пакета. Слово
 * кнопки «Старт» — надпись теста.
 */
import { useEffect, useRef } from "react";
import type { ScenarioInput } from "@shared/sim/upgrade";
import type { SimPenalties } from "@shared/sim/scoring";
import type { SimScoringInput } from "@shared/sim/grade";
import { renderSimRulesDialog, simRules } from "@shared/sim/cover";
import { renderScreenInto } from "@shared/template/render-screen";
import { SIM_DIALOG_ACTIONS, simRulesDialogView } from "@shared/template/sim-chrome";
import { DS_SHADOW_CSS } from "@/components/template-screen";
import { applySkin, requestScenarioFullscreen, type ScenarioSkin } from "./scenario-run";

export interface SimRulesDialogProps {
  open: boolean;
  scenario: ScenarioInput;
  /** Действующие штрафы вопроса в этом тесте; `null` — неизвестны, строки о балле не будет. */
  penalties: SimPenalties | null;
  /** Шаг П4: разрешённая оценка вопроса в тесте; по осям окно говорит о составе балла и пороге. */
  scoring?: SimScoringInput | null;
  /** Шаг П4в: шаблон экрана вопроса — его CSS, макет окна и надписи. Нет — встроенное окно ядра. */
  skin?: ScenarioSkin | null;
  onCancel: () => void;
  /** «Старт»: полный экран уже запрошен, хосту остаётся смонтировать плеер. */
  onStart: () => void;
}

/**
 * Окно правил сценария.
 *
 * @param props сценарий, штрафы, шаблон и обработчики «Отмена» / «Старт»
 * @returns хост теневого корня окна или ничего, пока окно закрыто
 */
export function SimRulesDialog({ open, scenario, penalties, scoring, skin, onCancel, onStart }: SimRulesDialogProps) {
  const host = useRef<HTMLDivElement | null>(null);
  // The owner passes fresh callbacks on every render; the window must not be redrawn for that.
  const handlers = useRef({ onCancel, onStart });
  handlers.current = { onCancel, onStart };

  useEffect(() => {
    const el = host.current;
    if (!open || !el) return;
    const shadow = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    shadow.replaceChildren();
    if (skin?.css) applySkin(el, shadow, skin);
    else {
      const ds = document.createElement("style");
      ds.textContent = DS_SHADOW_CSS;
      shadow.appendChild(ds);
      el.classList.add("ou", "ou--light");
    }
    const root = document.createElement("div");
    shadow.appendChild(root);
    // Шаги П2 и П5: прогон участника на вебе всегда пишет полный след, и окно говорит об этом (эскиз 3.9).
    const labels = skin?.sim?.labels ?? null;
    const rules = simRules(scenario, penalties, scoring, { recorded: true, labels });
    if (skin?.sim?.dialog) {
      renderScreenInto(root, { layout: skin.sim.dialog, context: { sim: { dialog: simRulesDialogView(rules, labels) } } });
    } else {
      root.innerHTML = renderSimRulesDialog(rules, labels);
    }
    const onClick = (e: MouseEvent) => {
      const action = (e.target as Element | null)?.closest?.("[data-action]")?.getAttribute("data-action");
      if (action === SIM_DIALOG_ACTIONS.rulesCancel) handlers.current.onCancel();
      if (action === SIM_DIALOG_ACTIONS.rulesStart) {
        requestScenarioFullscreen();
        handlers.current.onStart();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handlers.current.onCancel();
    };
    root.addEventListener("click", onClick);
    root.addEventListener("keydown", onKey);
    root.querySelector<HTMLElement>(`[data-action="${SIM_DIALOG_ACTIONS.rulesStart}"]`)?.focus();
    return () => {
      root.removeEventListener("click", onClick);
      root.removeEventListener("keydown", onKey);
      root.remove();
    };
  }, [open, scenario, penalties, scoring, skin]);

  if (!open) return null;
  return <div ref={host} className="tb-sim-rules-host" data-testid="sim-rules-window" />;
}
