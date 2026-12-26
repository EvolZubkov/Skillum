/**
 * @module tests/report-sim-block
 *
 * Step П4в (П4в-5): the report block «Практические задания» of every template prints the run cards the results
 * screen prints — one card per delivered scenario, its outcome, the bar of a graded run and the rows the core
 * built — through the REAL layouts; and prints nothing when the attempt has no runs (the test delivered no
 * scenario or the author hid the sub-block).
 */
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { renderReportInto } from "@shared/report/render-report";
import { resolveReportDocument } from "@shared/report/report-document";
import type { SimRunCard } from "@shared/sim/run-card";
import { buildReportFixtureContext } from "./helpers/report-fixture";
import { TEMPLATE_IDS, templateFile, type TemplateId } from "./helpers/template-roots";

const GRADED: SimRunCard = {
  title: "Регистрация входящего письма",
  statusLabel: "Цель достигнута",
  passClass: "is-pass",
  graded: true,
  percent: 95,
  rows: [
    { label: "Маршрут", value: "Кнопка «Создать»" },
    { label: "Эффективность пути", value: "95 %", note: "10 шагов; хватает 9,5 шага" },
    { label: "Итог", value: "95 %", note: "произведение осей, доля цены задания", total: true },
  ],
};

const UNGRADED: SimRunCard = {
  title: "Знакомство с карточкой документа",
  statusLabel: "Без оценки",
  passClass: "tb-tone--neutral",
  graded: false,
  rows: [{ label: "Финал", value: "Задание завершено" }],
};

const read = (id: TemplateId, rel: string): string => fs.readFileSync(templateFile(id, rel), "utf8");

/** Renders the template's report document with only the `simulations` block. */
function render(id: TemplateId, simulations: SimRunCard[] | undefined): HTMLElement {
  const manifest = JSON.parse(read(id, "manifest.json"));
  const base = buildReportFixtureContext(manifest) as { result: Record<string, unknown> };
  const context = { ...base, result: { ...base.result, simulations } };
  const doc = resolveReportDocument(manifest, "report", [
    { block: "simulations", sortOrder: 0, enabled: true, templateKey: null, valuesJson: {}, settingsJson: {} },
  ]);
  const blocks = doc.blocks.filter((b) => b.block === "simulations");
  expect(blocks, `${id}: the document offers the block`).toHaveLength(1);
  const stage = document.createElement("div");
  renderReportInto(stage, {
    shell: read(id, "layouts/report/shell.html"),
    context,
    blocks: blocks.map((b) => ({ ...b, layout: read(id, b.layoutFile) })),
  });
  return stage;
}

describe.each(TEMPLATE_IDS)("report block «Практические задания» of %s", (id) => {
  it("prints a card per run: outcome, the bar of a graded run, the rows and the total", () => {
    const el = render(id, [GRADED, UNGRADED]);
    expect(el.querySelector(".tb-report__title")?.textContent?.trim()).toBe("Практические задания");
    const cards = [...el.querySelectorAll(".tb-report__sim")];
    expect(cards).toHaveLength(2);
    expect(cards[0].classList.contains("is-pass")).toBe(true);
    expect(cards[0].querySelector(".tb-report__topic-verdict")?.textContent?.trim()).toBe("Цель достигнута");
    expect(cards[0].querySelector<HTMLElement>(".tb-report__topic-bar-fill")?.style.width).toBe("95%");
    expect(cards[0].querySelectorAll(".tb-report__sim-row")).toHaveLength(3);
    expect(cards[0].querySelector(".tb-report__sim-row--total")?.textContent).toContain("95 %");
    expect(cards[0].querySelector(".tb-report__sim-note")?.textContent).toBe("10 шагов; хватает 9,5 шага");
    expect(cards[1].classList.contains("tb-tone--neutral")).toBe(true);
    expect(cards[1].querySelector(".tb-report__topic-bar")).toBeNull();
    expect(cards[1].textContent).toContain("Задание завершено");
  });

  it("prints nothing without runs", () => {
    expect(render(id, undefined).querySelector(".tb-report__sims")).toBeNull();
    expect(render(id, []).querySelector(".tb-report__sims")).toBeNull();
  });
});
