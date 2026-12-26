// @vitest-environment jsdom
/**
 * @module client/pages/learner/__tests__/use-toast-clearance.test
 *
 * The attempt screen lifts the toast stack above the scene footer, so a toast never covers
 * «Принять» / «Далее» / «Завершить тест» (found on the test stand on 2026-12-26: the resume
 * toast «Тест восстановлен» sat on «Принять» of a scenario for five seconds).
 */
import { afterEach, describe, expect, it } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { measureToastClearance, useToastClearance, TOAST_CLEARANCE_VAR } from "../use-toast-clearance";

/** A template-screen host whose shadow footer starts `top` px from the viewport top. */
function mountScene(top: number | null): HTMLElement {
  const host = document.createElement("div");
  host.setAttribute("data-template-screen", "");
  const shadow = host.attachShadow({ mode: "open" });
  if (top !== null) {
    const foot = document.createElement("footer");
    foot.className = "tb-scene__foot";
    foot.getBoundingClientRect = () => ({ top, bottom: top + 72, left: 0, right: 1280, width: 1280, height: 72, x: 0, y: top, toJSON: () => ({}) });
    shadow.appendChild(foot);
  }
  document.body.appendChild(host);
  return host;
}

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.style.removeProperty(TOAST_CLEARANCE_VAR);
});

describe("measureToastClearance", () => {
  it("равна расстоянию от верха нижней панели до низа окна", () => {
    mountScene(696);
    expect(measureToastClearance(document, 768)).toBe(72);
  });

  it("ноль, когда нижней панели нет", () => {
    mountScene(null);
    expect(measureToastClearance(document, 768)).toBe(0);
  });

  it("ноль, когда панель ниже окна (страница прокручивается)", () => {
    mountScene(900);
    expect(measureToastClearance(document, 768)).toBe(0);
  });

  it("панель нулевой высоты (скрыта) не учитывается", () => {
    const host = mountScene(null);
    const foot = document.createElement("footer");
    foot.className = "tb-scene__foot";
    foot.getBoundingClientRect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) });
    host.shadowRoot!.appendChild(foot);
    expect(measureToastClearance(document, 768)).toBe(0);
  });
});

describe("useToastClearance", () => {
  it("ставит переменную на корень документа и снимает её при уходе с экрана", async () => {
    mountScene(window.innerHeight - 80);
    const { unmount } = renderHook(() => useToastClearance());
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue(TOAST_CLEARANCE_VAR)).toBe("80px"),
    );
    unmount();
    expect(document.documentElement.style.getPropertyValue(TOAST_CLEARANCE_VAR)).toBe("");
  });

  it("замечает хост, который получил тень уже после вставки в документ", async () => {
    renderHook(() => useToastClearance());
    // Как делает TemplateScreen: элемент вставлен, тень и сцена появляются позже, в эффекте.
    const host = document.createElement("div");
    host.setAttribute("data-template-screen", "");
    document.body.appendChild(host);
    await new Promise((r) => setTimeout(r, 40));
    const shadow = host.attachShadow({ mode: "open" });
    const foot = document.createElement("footer");
    foot.className = "tb-scene__foot";
    const top = window.innerHeight - 56;
    foot.getBoundingClientRect = () => ({ top, bottom: top + 56, left: 0, right: 1, width: 1, height: 56, x: 0, y: top, toJSON: () => ({}) });
    shadow.appendChild(foot);
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue(TOAST_CLEARANCE_VAR)).toBe("56px"),
    );
  });

  it("перемеряет, когда экран перерисовал сцену", async () => {
    const host = mountScene(null);
    renderHook(() => useToastClearance());
    const foot = document.createElement("footer");
    foot.className = "tb-scene__foot";
    const top = window.innerHeight - 64;
    foot.getBoundingClientRect = () => ({ top, bottom: top + 64, left: 0, right: 1, width: 1, height: 64, x: 0, y: top, toJSON: () => ({}) });
    host.shadowRoot!.appendChild(foot);
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue(TOAST_CLEARANCE_VAR)).toBe("64px"),
    );
  });
});
