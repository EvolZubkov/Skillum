/**
 * @module features/sim-editor/__tests__/console-checks
 * @description Stage К2, task 11 (PLAN_sim_console_k2.md; card 17.16): a problem of a console leads to its place — the
 * console, its mode, a command of the dictionary or a subcommand, a command of a mode (an arrow or a command on the
 * spot), a place on a scene — and its link reads as the place.
 */
import { describe, it, expect } from "vitest";
import { withConsole } from "../../../../../tests/helpers/sim-console";
import { problemTarget, whereLabel } from "../problems/where";

describe("К2, task 11: the place of a console problem", () => {
  const s = withConsole();
  const dev = s.variants[0].id;
  const sc = s.variants[0].start;

  it("every console place is a selection of the window in «Структура»", () => {
    for (const w of [
      { kind: "console", console: "router" },
      { kind: "console", console: "router", mode: "iface" },
      { kind: "consoleCommand", console: "router", command: "ip/address" },
      { kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" },
      { kind: "consolePlace", device: dev, scene: sc, console: "router" },
    ] as const) {
      expect(problemTarget(w)).toEqual({ tab: "structure", select: w });
    }
  });

  it("the link reads as the place: a command as typed, a command of a mode with its mode", () => {
    expect(whereLabel(s, { kind: "console", console: "router" })).toBe("Консоли › Консоль маршрутизатора");
    expect(whereLabel(s, { kind: "consoleCommand", console: "router", command: "ip/address" })).toBe("Консоли › ip › address");
    expect(whereLabel(s, { kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" }))
      .toBe("Консоли › Консоль маршрутизатора › Режим «Настройка» › interface");
    expect(whereLabel(s, { kind: "consoleScope", console: "router", command: "clear" }))
      .toBe("Консоли › Консоль маршрутизатора › Во всех режимах › clear");
  });
});

describe("К2, task 13: the place of an attribute problem", () => {
  it("an attribute is labelled in «Атрибуты системы», a field with a place in «Поля»", () => {
    const s = withConsole((x) => {
      const v = x.variants[0];
      const scene = v.scenes.find((y) => y.id === v.start)!;
      x.fields = [...(x.fields ?? []), { id: "placed", title: "Тема", kind: "text" }];
      scene.fields = [...(scene.fields ?? []), { field: "placed", x: 0, y: 0, w: 100, h: 20 }];
    });
    expect(whereLabel(s, { kind: "field", field: "ip0" })).toBe("Атрибуты системы › eth0: IP-адрес");
    expect(whereLabel(s, { kind: "field", field: "placed" })).toBe("Поля › Тема");
  });
});
