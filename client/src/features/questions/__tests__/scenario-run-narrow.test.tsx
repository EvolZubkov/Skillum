/**
 * @module client/features/questions/__tests__/scenario-run-narrow
 *
 * The web host of the narrow-window stub (PLAN_sim_narrow_screen.md, task 3): `ScenarioRun` hands the player
 * `narrowScreen` only when its owner asks for it (a participant's run), routes «Пропустить задание» to the
 * owner's latest callback without calling `onClose`, and leaves the author's run (no `narrowScreen`) unchecked.
 * A host of width 0 makes the participant's player wait: neither stub nor run (section 7, Н-16, Н-20).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { ScenarioRun } from "../scenario/scenario-run";
import { exampleFull } from "../../../../../tests/helpers/sim-example";

/** The reference example: two computer devices, the narrowest needs far more than 390 px. */
const scenario: Scenario = exampleFull();

beforeEach(() => {
  // jsdom lays nothing out: every element pretends to be a phone screen.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844, toJSON: () => ({}),
  } as DOMRect);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.getElementById("tbsim-css")?.remove();
});

describe("ScenarioRun и узкое окно", () => {
  it("участник: заглушка, «Пропустить задание» зовёт свежий onSkip, onClose не вызван", () => {
    const first = vi.fn();
    const latest = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <ScenarioRun scenario={scenario} caption="Тест" onClose={onClose} narrowScreen={{ subtitle: "Вопрос 2 из 5", onSkip: first }} />,
    );
    expect(screen.getByText("Это задание выполняется на большом экране")).toBeTruthy();
    rerender(<ScenarioRun scenario={scenario} caption="Тест" onClose={onClose} narrowScreen={{ subtitle: "Вопрос 2 из 5", onSkip: latest }} />);
    fireEvent.click(screen.getByRole("button", { name: "Пропустить задание" }));
    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("пропуска нет: «Вернуться к вопросу» зовёт onBack, onClose не вызван", () => {
    const onBack = vi.fn();
    const onClose = vi.fn();
    render(<ScenarioRun scenario={scenario} onClose={onClose} narrowScreen={{ onBack }} />);
    fireEvent.click(screen.getByRole("button", { name: "Вернуться к вопросу" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("участник, ширина хоста 0: ни заглушки, ни прогона, onClose не вызван", () => {
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}),
    } as DOMRect);
    const onClose = vi.fn();
    render(<ScenarioRun scenario={scenario} onClose={onClose} narrowScreen={{ onSkip: vi.fn() }} />);
    const host = screen.getByTestId("scenario-player");
    expect(host.querySelector(".tbsim__bar")).toBeNull();
    expect(host.querySelector(".ou-empty")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("автор: без narrowScreen — плеер с панелью, заглушки нет", () => {
    render(<ScenarioRun scenario={scenario} onClose={() => undefined} />);
    const host = screen.getByTestId("scenario-player");
    expect(host.querySelector(".tbsim__bar")).not.toBeNull();
    expect(host.querySelector(".ou-empty")).toBeNull();
  });
});
