/**
 * @module features/sim-replay/__tests__/replay-view.test
 * @description Step П6, task 6 (wireframe `docs/wireframes/sim-scenario-analytics.html`, states 2.13 — 2.18): the
 * replay of a run. The driver brings the participant's player to a moment by the protocol and back; the view without a
 * trace goes by the protocol and says so, with a trace draws the pointer and the keys, says where a cut trace stops
 * and where the run left its route; the steps, a click on a protocol row and Home move the replay; the switches are
 * remembered in the browser.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Scenario, SimResult } from "@shared/sim/contract";
import { ChunkBuilder, TRACE_MOD, type TraceEvent } from "@shared/sim/trace-codec";
import { readTrace } from "@shared/sim/trace-read";

import { createReplayDriver } from "../replay-driver";
import { ReplayView } from "../replay-view";
import { exampleE1 } from "../../../../../tests/helpers/sim-example";
import { clickZone, saveAndConfirm, startRun } from "../../../../../tests/helpers/sim-drive";

const scenario: Scenario = exampleE1();

/** The toolbar route to the finale, with time between the steps. */
function finaleRun(): SimResult {
  const { run, clock } = startRun(scenario);
  clock.advance(1000);
  clickZone(run, "home-inbox");
  clock.advance(2000);
  clickZone(run, "list-create");
  clock.advance(1000);
  run.commitField("num", "ВХ-1183");
  clock.advance(1000);
  run.commitField("topic", "Запрос коммерческого предложения");
  clock.advance(1000);
  clickZone(run, "form-corr");
  clock.advance(1000);
  clickZone(run, "dir-row-2");
  clickZone(run, "dir-choose");
  clock.advance(1000);
  run.commitField("exec", "petrova");
  clock.advance(1000);
  saveAndConfirm(run);
  return run.result();
}

/** Off the route: the card is cancelled. */
function offRun(): SimResult {
  const { run, clock } = startRun(scenario);
  clock.advance(1000);
  clickZone(run, "home-inbox");
  clock.advance(1000);
  clickZone(run, "list-create");
  clock.advance(2000);
  clickZone(run, "form-cancel");
  return run.result();
}

function traceOf(r: SimResult, events: TraceEvent[], truncated = false) {
  const b = new ChunkBuilder(r.startedAt, 0);
  for (const e of events) b.add(e);
  return readTrace(r.startedAt, [b.build(true, truncated)]);
}

const header = <h1>Воспроизведение прогона</h1>;

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("привод воспроизведения", () => {
  it("доводит прогон плеера до момента по протоколу и назад — заново с начала", () => {
    const r = finaleRun();
    const root = document.createElement("div");
    document.body.append(root);
    const driver = createReplayDriver(root, { scenario, answer: r, zoom: () => "fit" });
    driver.seek(0);
    expect(driver.player()?.run?.scene().id).toBe("home");
    expect(root.querySelector(".tbsim--view")).not.toBeNull();
    driver.seek(3500);
    expect(driver.player()?.run?.scene().id).toBe("form");
    driver.seek(r.durationMs);
    expect(driver.player()?.run?.done()).toBe(true);
    const before = driver.player();
    driver.seek(1500);
    expect(driver.player()).not.toBe(before);
    expect(driver.player()?.run?.scene().id).toBe("list");
    driver.destroy();
    root.remove();
  });
});

describe("вид воспроизведения", () => {
  it("без следа — по протоколу, с баннером и строками протокола; шаги, строка и Home двигают время", () => {
    const r = finaleRun();
    render(<ReplayView scenario={scenario} answer={r} trace={null} traceState="none" header={header} />);
    expect(screen.getByText("Следа у прогона нет — воспроизведение по протоколу")).toBeTruthy();
    expect(screen.queryByLabelText("Траектория")).toBeNull();
    expect(document.querySelector(".tbsim--view")).not.toBeNull();
    const total = `/ ${Math.floor(Math.round(r.durationMs / 1000) / 60)}:${String(Math.round(r.durationMs / 1000) % 60).padStart(2, "0")}`;
    expect(screen.getByText(`0:00 ${total}`)).toBeTruthy();

    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(screen.getByText(`0:01 ${total}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Следующее событие" }));
    expect(screen.getByText(`0:03 ${total}`)).toBeTruthy();
    const selected = document.querySelector(".tb-simreplay__protocol tbody tr.is-selected");
    expect(selected?.textContent).toContain("0:03");

    const rows = within(document.querySelector(".tb-simreplay__protocol") as HTMLElement).getAllByRole("row");
    const later = rows.find((tr) => tr.textContent?.includes("0:05"));
    fireEvent.click(later!);
    expect(screen.getByText(`0:05 ${total}`)).toBeTruthy();

    fireEvent.keyDown(document.body, { key: "Home" });
    expect(screen.getByText(`0:00 ${total}`)).toBeTruthy();
  });

  it("след удалён по сроку — так и сказано", () => {
    const r = finaleRun();
    render(<ReplayView scenario={scenario} answer={r} trace={null} traceState="expired" header={header} />);
    expect(screen.getByText("След удалён по сроку хранения теста")).toBeTruthy();
  });

  it("со следом: указатель и нажатые клавиши на моменте; обрезанный след — баннер и отметка на полосе", () => {
    const r = finaleRun();
    const trace = traceOf(r, [
      { t: 900, kind: "move", x: 100, y: 100 },
      { t: 1000, kind: "click", x: 120, y: 110 },
      { t: 1100, kind: "keydown", a: "KeyV", b: "v", c: TRACE_MOD.ctrl },
      { t: 1200, kind: "keyup", a: "KeyV", b: "v", c: TRACE_MOD.ctrl },
    ], true);
    render(<ReplayView scenario={scenario} answer={r} trace={trace} traceState="truncated" initialAt={1300} header={header} />);
    expect(screen.getByLabelText("Траектория")).toBeTruthy();
    const keys = screen.getByLabelText("Нажатые клавиши");
    expect(within(keys).getByText("Ctrl")).toBeTruthy();
    expect(within(keys).getByText("V")).toBeTruthy();
    expect(screen.getByText(/^След обрезан на /)).toBeTruthy();
    expect(screen.getByText("движение не записано")).toBeTruthy();
    expect(document.querySelector(".tb-simreplay-tl__cut")).not.toBeNull();
  });

  it("с полным следом указатель нарисован поверх сцены", () => {
    const r = finaleRun();
    const trace = traceOf(r, [{ t: 900, kind: "move", x: 100, y: 100 }]);
    render(<ReplayView scenario={scenario} answer={r} trace={trace} traceState="recorded" initialAt={950} header={header} />);
    expect(document.querySelector(".tbsim [data-testid='replay-cursor']")).not.toBeNull();
  });

  it("сход с маршрута: баннер с местом, отметка в легенде, подпись строки протокола", () => {
    const r = offRun();
    render(<ReplayView scenario={scenario} answer={r} trace={null} traceState="none" header={header} />);
    expect(screen.getByText("С 0:04 — не по маршруту «Кнопка «Создать»»")).toBeTruthy();
    expect(screen.getAllByText("сошёл с маршрута").length).toBe(2);
    expect(document.querySelector(".tb-simreplay-tl__mark--off")).not.toBeNull();
  });

  it("переключатели запоминаются в браузере", () => {
    const r = finaleRun();
    const view = render(<ReplayView scenario={scenario} answer={r} trace={null} traceState="none" header={header} />);
    fireEvent.click(screen.getByLabelText("Путь фокуса"));
    fireEvent.click(screen.getByLabelText("Пропускать паузы"));
    expect(JSON.parse(window.localStorage.getItem("tb.simReplay.prefs") ?? "{}")).toMatchObject({ focus: true, skip: false });
    view.unmount();
    render(<ReplayView scenario={scenario} answer={r} trace={null} traceState="none" header={header} />);
    expect((screen.getByLabelText("Путь фокуса") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Пропускать паузы") as HTMLInputElement).checked).toBe(false);
  });

  it("воспроизведение идёт и останавливается в конце", async () => {
    const r = finaleRun();
    render(<ReplayView scenario={scenario} answer={r} trace={null} traceState="none" initialAt={r.durationMs - 10} header={header} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Воспроизвести" }));
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(screen.getByRole("button", { name: "Воспроизвести" })).toBeTruthy();
  });
});
