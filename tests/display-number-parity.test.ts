// @vitest-environment jsdom
/**
 * @module tests/display-number-parity.test
 *
 * A partial score reads the same wherever a layout binds it: the shared renderer and the package's
 * own `templateCore.js` and `renderers.js` agree on every number of an attempt.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderScreenInto } from "../shared/template/render-screen";
import { renderResultField } from "../shared/template/renderers";

const app = (file: string) => readFileSync(path.join(process.cwd(), "server/scorm/template/app", file), "utf8");

interface PackageCore {
  _internal: { renderPathOnlyDsl(root: HTMLElement, data: unknown): void };
  renderers: { render(field: unknown, context: unknown): string };
}

/** The package's modules, evaluated the way the package does. */
function loadPackage(): PackageCore {
  new Function(app("templateCore.js"))();
  new Function("TEST_DATA", app("render/renderers.js"))(undefined);
  return (window as unknown as { TestBuilder: PackageCore }).TestBuilder;
}

const pkg = loadPackage();

/** The text each of the four printers gives for one path. */
function printed(context: unknown, bound: string): string[] {
  const layout = `<b data-path="${bound}"></b>`;
  const shared = document.createElement("div");
  renderScreenInto(shared, { layout, context });
  const own = document.createElement("div");
  own.innerHTML = layout;
  pkg._internal.renderPathOnlyDsl(own, context);
  const field = { path: bound, renderer: "core.textMetric" };
  const value = (html: string) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    return el.querySelector(".renderer__value")!.textContent!;
  };
  return [
    shared.querySelector("b")!.textContent!, own.textContent!,
    value(renderResultField(field, context)), value(pkg.renderers.render(field, context)),
  ];
}

describe("a number of an attempt bound by a path", () => {
  it.each([
    ["result.earnedPoints", { result: { earnedPoints: 0.95, possiblePoints: 1 } }, "0,95"],
    ["result.earnedPoints", { result: { earnedPoints: 0.8636, possiblePoints: 1 } }, "0,9"],
    ["result.earnedPoints", { result: { earnedPoints: 0.996, possiblePoints: 1 } }, "0,99"],
    ["result.earnedPoints", { result: { earnedPoints: 0.04, possiblePoints: 1 } }, "0,04"],
    ["result.earnedPoints", { result: { earnedPoints: 0.001, possiblePoints: 1 } }, "0,01"],
    ["result.earnedPoints", { result: { earnedPoints: 1 - 1e-12, possiblePoints: 1 } }, "1"],
    ["result.earnedPoints", { result: { earnedPoints: 2.96 } }, "3"],
    ["result.earnedPoints", { result: { earnedPoints: 0, possiblePoints: 0 } }, "0"],
    ["result.scorePercent", { result: { scorePercent: 99.96 } }, "99,9"],
    ["result.scorePercent", { result: { scorePercent: 100 } }, "100"],
    ["sectionResult.scorePercent", { sectionResult: { scorePercent: 99.96 } }, "99,9"],
    ["state.priorResult.percent", { state: { priorResult: { percent: 99.96 } } }, "99,9"],
    ["result.scorePercent", { result: { scorePercent: 69.96 } }, "69,9"],
    ["result.earnedPoints", { result: { earnedPoints: 6.96, possiblePoints: 10 } }, "6,96"],
    ["result.earnedPoints", { result: { earnedPoints: 99.96, possiblePoints: 100 } }, "99,96"],
    ["a.v", { a: { v: 99.96 } }, "100"],
  ])("%s of %j reads «%s»", (bound, context, text) => {
    expect(printed(context, bound)).toEqual([text, text, text, text]);
  });

  it("the percent under a bar, a ring and segments is measured against 100", () => {
    const context = { v: 99.96 };
    for (const renderer of ["core.progressBar", "core.ringChart", "core.segmentedProgress"]) {
      const field = { path: "v", renderer, rendererOptions: { showValue: true } };
      expect(renderResultField(field, context)).toContain(">99,9%<");
      expect(pkg.renderers.render(field, context)).toContain(">99,9%<");
    }
  });
});
