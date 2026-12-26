/**
 * @module client/features/questions/__tests__/scenario-run-trace
 *
 * Steps П2 and П5 (PLAN_sim_trace.md, task 6), the web host: a participant's run posts its trace chunks to the
 * attempt and goes quiet for the rest of the run once the server refuses one; the rules window tells the
 * participant that the run is recorded (wireframe 3.9).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { SIM_RECORDED_LINE } from "@shared/sim/cover";
import { webTraceSender } from "../scenario/scenario-run";
import { SimRulesDialog } from "../scenario/sim-rules-dialog";
import { exampleFull } from "../../../../../tests/helpers/sim-example";

const chunk = { v: 1 as const, run: "2026-12-25T10:00:00.000Z", seq: 0, final: false, truncated: false, enc: "json" as const, body: "e30=" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("след прогона на вебе", () => {
  it("кусок уходит в попытку с вопросом", async () => {
    const fetchStub = vi.fn(async () => new Response(JSON.stringify({ stored: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchStub);
    await webTraceSender({ attemptId: "a-1", questionId: "q-1" })(chunk);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    const [url, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/attempts/a-1/sim-trace");
    expect(init.keepalive).toBe(true);
    expect(JSON.parse(String(init.body))).toMatchObject({ questionId: "q-1", seq: 0, run: chunk.run });
  });

  it("после отказа сервера прогон больше не шлёт, а сбой сети не мешает следующему куску", async () => {
    const fetchStub = vi.fn(async () => new Response("{}", { status: 409 }));
    vi.stubGlobal("fetch", fetchStub);
    const send = webTraceSender({ attemptId: "a-1", questionId: "q-1" });
    await send(chunk);
    await send({ ...chunk, seq: 1 });
    expect(fetchStub).toHaveBeenCalledTimes(1);

    const flaky = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", flaky);
    const again = webTraceSender({ attemptId: "a-2", questionId: "q-1" });
    await again(chunk);
    await again({ ...chunk, seq: 1 });
    expect(flaky).toHaveBeenCalledTimes(2);
  });

  it("окно правил участника говорит о записи", () => {
    const scenario: Scenario = exampleFull();
    render(<SimRulesDialog open scenario={scenario} penalties={null} onCancel={() => undefined} onStart={() => undefined} />);
    // Step П4в: the window lives in a shadow root, drawn from the template's layout or the core's built-in markup.
    const win = screen.getByTestId("sim-rules-window").shadowRoot!;
    expect(win.textContent).toContain(SIM_RECORDED_LINE);
  });
});
