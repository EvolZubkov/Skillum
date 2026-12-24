/**
 * @module features/sim-editor/__tests__/key-binding
 * @description Plan Э4, task 5: key bindings of a scene (decisions Э4-11, Э4-14, Э4-21; cards 7.1, 7.10). The
 * recording normalises a press by the rule of the player, waits on a lone modifier, does not take a combination the
 * browser keeps and takes Esc; a repeat on the scene is written with the error «На сцене уже есть …»; the tree shows
 * «Действия › Сочетания клавиш»; the panel records one edit and keeps the old combination on «Отмена».
 */
import { describe, it, expect } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { addKey, keysTaken } from "../document/keys";
import { sceneOf } from "../document/objects";
import { keyParts, recordKey, takenError, RESERVED_ERROR } from "../inspector/key-record";
import { KeyPanel, NewKeyPanel } from "../inspector/key-panel";
import { buildTree } from "../tree/tree-model";
import { keyRowMenu, sceneAddMenu } from "../tree/row-menus";
import type { TreeItem } from "../tree/tree-model";

const D = "monitor-wuxga";
const S1 = "scene-1";

/** One scene with Ctrl+S. */
function example(): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [{ title: "Карточка", file: "/api/media/a1", w: 1920, h: 1200 }], {}).scenario;
  return addKey(s, D, S1, "Ctrl+S")!.scenario;
}

/** A key event as the browser gives it. */
const press = (code: string, mods: Partial<Record<"ctrlKey" | "altKey" | "shiftKey" | "metaKey", boolean>> = {}, key = "") =>
  ({ code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

describe("запись сочетания", () => {
  it("правило плеера: физическая клавиша, модификаторы по порядку", () => {
    expect(recordKey(press("KeyS", { ctrlKey: true }, "ы"))).toEqual({ kind: "keys", keys: "Ctrl+S" });
    expect(recordKey(press("F10", { shiftKey: true }))).toEqual({ kind: "keys", keys: "Shift+F10" });
    expect(recordKey(press("Enter", { ctrlKey: true, altKey: true, shiftKey: true }))).toEqual({ kind: "keys", keys: "Ctrl+Alt+Shift+Enter" });
  });

  it("одиночный модификатор ждёт, Esc записывается", () => {
    expect(recordKey(press("ControlLeft", { ctrlKey: true }, "Control"))).toEqual({ kind: "wait" });
    expect(recordKey(press("ShiftLeft", { shiftKey: true }, "Shift"))).toEqual({ kind: "wait" });
    expect(recordKey(press("Escape", {}, "Escape"))).toEqual({ kind: "keys", keys: "Escape" });
  });

  it("сочетание из перечня «не отменяются» не записывается", () => {
    expect(recordKey(press("KeyW", { ctrlKey: true }))).toEqual({ kind: "reserved", keys: "Ctrl+W" });
    expect(recordKey(press("F5"))).toEqual({ kind: "reserved", keys: "F5" });
    expect(recordKey(press("F4", { altKey: true }))).toEqual({ kind: "reserved", keys: "Alt+F4" });
  });

  it("клавиши по одной и текст повтора", () => {
    expect(keyParts("Ctrl+Shift+S")).toEqual(["Ctrl", "Shift", "S"]);
    expect(takenError("Ctrl+S")).toBe("На сцене уже есть Ctrl+S");
  });

  it("повтор на сцене пишется, проверка его видит", () => {
    const r = addKey(example(), D, S1, "Ctrl+S")!;
    expect(sceneOf(r.scenario, D, S1)!.keys!.map((k) => k.id)).toEqual(["key-1", "key-2"]);
    expect(keysTaken(r.scenario, D, S1, "ctrl+s", r.id)?.id).toBe("key-1");
  });
});

describe("дерево и меню", () => {
  it("«Действия › Сочетания клавиш» со строкой-сочетанием", () => {
    const s = example();
    const all = (i: TreeItem): TreeItem[] => [i, ...(i.children ?? []).flatMap(all)];
    const scene = all(buildTree(s))
      .find((i) => i.sel.kind === "scene" && i.sel.scene === S1 && i.children)!;
    const actions = scene.children!.find((c) => c.label === "Действия")!;
    expect(actions.meta).toBe("1");
    const keys = actions.children!.find((c) => c.label === "Сочетания клавиш")!;
    expect(keys.children!.map((k) => [k.label, k.icon, k.sel])).toEqual([["Ctrl+S", "keyboard", { kind: "key", device: D, scene: S1, key: "key-1" }]]);
  });

  it("«Сочетание клавиш» в «+» сцены доступно; меню строки", () => {
    const add = sceneAddMenu().find((e) => e.kind === "item" && e.command === "insertKey");
    expect(add && add.kind === "item" && !add.disabled).toBe(true);
    expect(keyRowMenu().filter((e) => e.kind === "item").map((e) => e.kind === "item" && e.label)).toEqual(["Записать сочетание", "Реакции…", "Удалить"]);
    expect(keyRowMenu().find((e) => e.kind === "item" && e.label === "Удалить")).toMatchObject({ shortcut: "Delete", danger: true });
  });
});

/** The panel of key-1 over a scenario it edits, as the window does. */
function Harness(p: { start: Scenario; onDoc?: (s: Scenario) => void }) {
  const [doc, setDoc] = useState(p.start);
  const [rec, setRec] = useState(false);
  const sc = sceneOf(doc, D, S1)!;
  return (
    <KeyPanel
      scenario={doc}
      variant={doc.variants[0]}
      scene={sc}
      binding={sc.keys![0]}
      recording={rec}
      onRecording={setRec}
      apply={(_l, run) => { const next = run(doc); if (next) { setDoc(next); p.onDoc?.(next); } }}
    />
  );
}

describe("панель сочетания", () => {
  it("«Записать»: первое нажатие с клавишей — одна правка, запись кончается", () => {
    let last: Scenario | null = null;
    let edits = 0;
    render(<Harness start={example()} onDoc={(s) => { last = s; edits += 1; }} />);
    expect(screen.getAllByText("Ctrl").length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Записать" }));
    expect(screen.getByPlaceholderText("Нажмите сочетание клавиш…")).toBeTruthy();
    fireEvent.keyDown(window, { code: "ShiftLeft", key: "Shift", shiftKey: true });
    fireEvent.keyDown(window, { code: "F10", key: "F10", shiftKey: true });
    expect(edits).toBe(1);
    expect(sceneOf(last!, D, S1)!.keys![0].keys).toBe("Shift+F10");
    expect(screen.queryByPlaceholderText("Нажмите сочетание клавиш…")).toBeNull();
    expect(screen.getByText("F10")).toBeTruthy();
  });

  it("сочетание браузера — ошибка, запись продолжается; «Отмена» оставляет прежнее", () => {
    let edits = 0;
    render(<Harness start={example()} onDoc={() => { edits += 1; }} />);
    fireEvent.click(screen.getByRole("button", { name: "Записать" }));
    fireEvent.keyDown(window, { code: "KeyW", key: "w", ctrlKey: true });
    expect(screen.getByText(RESERVED_ERROR)).toBeTruthy();
    expect(screen.getByPlaceholderText("Нажмите сочетание клавиш…")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Отмена" }));
    expect(edits).toBe(0);
    expect(screen.getByText("S")).toBeTruthy();
  });

  it("клик мимо — прежнее сочетание", () => {
    render(<Harness start={example()} />);
    fireEvent.click(screen.getByRole("button", { name: "Записать" }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByPlaceholderText("Нажмите сочетание клавиш…")).toBeNull();
  });

  it("повтор на сцене — ошибка под полем", () => {
    const s = addKey(example(), D, S1, "Ctrl+S")!.scenario;
    render(<Harness start={s} />);
    expect(screen.getByText("На сцене уже есть Ctrl+S")).toBeTruthy();
  });

  it("новое сочетание: первое нажатие отдаёт клавиши", () => {
    const got: string[] = [];
    render(<NewKeyPanel onCancel={() => undefined} onRecorded={(k) => got.push(k)} />);
    fireEvent.keyDown(window, { code: "Escape", key: "Escape" });
    expect(got).toEqual(["Escape"]);
  });
});
