/**
 * @module demo/console-config
 * @description What the console autopilot builds: a network engineer's workstation with a router terminal, where the
 * participant brings up the office interface of router R1 from the command line. One scene (the screenshot of the
 * workstation), one console over its terminal window, four modes of the router's CLI, a privileged mode behind a
 * password, the interface settings stored in system attributes, and a goal that checks them.
 * The console frame is in pixels of the screenshot ([x, y, width, height]); `screens-src/console.html` is the page
 * the screenshot was taken from.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export default {
  /** The topic the question goes to. */
  topic: "Demo day: симуляторы",
  /** The task text of the question. */
  prompt: "Поднимите интерфейс eth0 маршрутизатора R1 в сторону ЛВС офиса: адрес 10.0.0.1/24",
  /** The workstation screenshot: the only scene. */
  screenshot: path.join(here, "screens", "console", "01-терминал.png"),
  /** The scene's title: the screenshot's file name. */
  scene: "01-терминал",
  /** The console and where it stands on the scene: over the terminal window of the screenshot. */
  console: {
    title: "Консоль R1",
    prompt: "R1>",
    banner: "User Access Verification",
    frame: [524, 150, 1352, 1004],
  },
  /** System attributes: what the participant sets, kept without a place on the scene. */
  attributes: [
    { kind: "Текст", title: "Интерфейс", id: "iface" },
    { kind: "Текст", title: "IP-адрес", id: "ip" },
    { kind: "Текст", title: "Маска", id: "mask" },
    { kind: "Признак", title: "Включён", id: "up" },
  ],
  /**
   * The command dictionary. `sub` — a subcommand; `args` — arguments, each written into an attribute.
   * Where a command works and what it does is drawn on the graph later.
   */
  commands: [
    { name: "enable", summary: "Привилегированный режим" },
    { name: "configure", summary: "Настройка", sub: { name: "terminal", summary: "Настройка с терминала" } },
    { name: "interface", summary: "Настройка интерфейса", args: [{ title: "имя", field: "Интерфейс" }] },
    {
      name: "ip", summary: "Настройка IP",
      sub: { name: "address", summary: "Адрес интерфейса", args: [{ title: "адрес", field: "IP-адрес" }, { title: "маска", field: "Маска" }] },
    },
    { name: "no", summary: "Отменить настройку", sub: { name: "shutdown", summary: "Включить интерфейс" } },
    { name: "end", summary: "Вернуться в привилегированный режим" },
    { name: "write", summary: "Записать", sub: { name: "memory", summary: "Сохранить конфигурацию" } },
  ],
  /** The modes: the first one exists from the start and is renamed, the others are added on the graph. */
  modes: [
    { title: "Пользователь", prompt: "R1>" },
    { title: "Привилегированный", prompt: "R1#" },
    { title: "Настройка", prompt: "R1(config)#" },
    { title: "Интерфейс", prompt: "R1(config-if)#" },
  ],
  /** The password of the privileged mode, and what the router says to a wrong one. */
  password: { ask: "Password:", value: "cisco", wrong: "% Bad secrets" },
  /** The transitions besides `enable`: command, from, to, and what the console prints on the way. */
  transitions: [
    { command: "configure terminal", from: 1, to: 2, print: "Enter configuration commands, one per line.  End with CNTL/Z." },
    { command: "interface", from: 2, to: 3 },
    { command: "end", from: 3, to: 1 },
  ],
  /** The message of `no shutdown`; `{{iface}}` is the attribute «Интерфейс». */
  linkUp: "[ok]%LINK-5-CHANGED: Interface {{iface}}, changed state to up[/]",
  /** What `write memory` prints before the run ends. */
  saved: "Building configuration...\n[ok][OK][/]",
  /** The goal: one check per attribute. `value: true` — a flag that must be set. */
  checks: [
    { title: "Выбран интерфейс eth0", field: "Интерфейс", value: "eth0" },
    { title: "Адрес 10.0.0.1", field: "IP-адрес", value: "10.0.0.1" },
    { title: "Маска /24", field: "Маска", value: "255.255.255.0" },
    { title: "Интерфейс включён", field: "Включён", value: true },
  ],
  /** What the engineer types in the test run: one typo and one wrong password on the way. */
  session: [
    "enabel",
    "enable", "cisko",
    "enable", "cisco",
    "configure terminal",
    "interface eth0",
    "ip address 10.0.0.1 255.255.255.0",
    "no shutdown",
    "end",
    "write memory",
  ],
};
