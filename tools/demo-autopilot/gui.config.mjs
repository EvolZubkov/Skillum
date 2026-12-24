/**
 * @module demo/gui-config
 * @description What the GUI autopilot builds: a business-trip request on an employee portal. The base archive
 * (`screens/gui/base.scenario.zip`, made by `gui-base.mjs`) brings three scenes — the list of requests, the request
 * form and the confirmation — with their screenshots, the images of the menu level, the city list and the hidden
 * notes, the button zones and the operation «Заявка отправлена». The autopilot adds the rest live: a menu bar with a
 * drop-down level, a city list, transport radio buttons, a hotel check box, masked dates, a required purpose with a
 * validation message, a hotkey with a delayed message, the tab order and the goal.
 * Frames are pixels of the screenshot, [x, y, width, height], read from `screens/gui/layout.json`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
/** The frames measured by `gui-base.mjs` on the pages the screenshots were taken from. */
const L = JSON.parse(readFileSync(path.join(here, "screens", "gui", "layout.json"), "utf8"));

export default {
  /** The topic the question goes to. */
  topic: "Demo day: симуляторы",
  /** The task text of the question. */
  prompt: "Оформите заявку на командировку в Казань с 12.01.2027 по 16.01.2027: поездом, с гостиницей, цель — «Аудит филиала»",
  /** The base archive: scenes, screenshots and buttons. */
  archive: path.join(here, "screens", "gui", "base.scenario.zip"),
  /** The scenes of the base, by title. */
  scenes: { list: "Мои заявки", form: "Новая заявка", done: "Заявка отправлена" },
  /** The menu bar of the list and its drop-down level. */
  menu: {
    bar: { title: "Главное меню", item: "Заявка", key: "З", frame: L.list.ids["bar-request"] },
    drop: {
      title: "Заявка",
      media: "Меню «Заявка»",
      frame: L.list.lvls["menu-request"].frame,
      items: [
        { title: "Новая командировка", key: "Н", frame: L.list.lvls["menu-request"].items["new-trip"] },
        { title: "Мои заявки", key: "М", frame: L.list.lvls["menu-request"].items["my-requests"] },
        { title: "Выход", key: "В", frame: L.list.lvls["menu-request"].items.exit },
      ],
    },
  },
  /** The city: a choice shown as a drop-down list. */
  city: {
    title: "Город",
    id: "city",
    frame: L.form.ids.city,
    media: "Список городов",
    /** The rows of the open list, for the test run. */
    rows: Object.values(L.form.lvls["city-list"].items),
    options: ["Москва", "Казань", "Новосибирск", "Санкт-Петербург"],
    correct: "Казань",
    /** «Текст в пустом поле»: the player draws it over the screenshot, where the list covers its own prompt. */
    placeholder: "Выберите город",
  },
  /** The dates: text fields with a mask. */
  dates: [
    { title: "Дата начала", id: "date-from", frame: L.form.ids["date-from"], value: "12.01.2027" },
    { title: "Дата окончания", id: "date-to", frame: L.form.ids["date-to"], value: "16.01.2027" },
  ],
  /** The date mask: 0 is a digit. */
  mask: "00.00.0000",
  /** The transport: a choice shown as radio buttons, one row per option; the frame takes the three rows. */
  transport: {
    title: "Транспорт",
    id: "transport",
    frame: [L.form.ids["tr-train"][0], L.form.ids["tr-train"][1], L.form.ids["tr-train"][2], L.form.ids["tr-car"][1] + L.form.ids["tr-car"][3] - L.form.ids["tr-train"][1]],
    options: ["Поезд", "Самолёт", "Автомобиль"],
    correct: "Поезд",
  },
  /**
   * The left indent of the text in fields, stage px («Вид информационной системы» › «Отступ слева»): the text of the
   * screenshot's inputs and list rows stands 10 css px inside a 1 px border, ×1.5 — about 16.
   */
  indent: 16,
  /** The hotel: a check box that shows the note about the booking. */
  hotel: { title: "Нужна гостиница", id: "hotel", frame: L.form.ids.hotel, note: "hotel-note" },
  /** The purpose: a required text field, and the message under it. */
  purpose: { title: "Цель поездки", id: "purpose", frame: L.form.ids.purpose, value: "Аудит филиала", error: "purpose-error" },
  /** The hotkey of the form: saving a draft, a message that changes after a pause. */
  save: { title: "Сохранить черновик", keys: "Ctrl+S", saving: "saving", saved: "saved", delayMs: 1500 },
  /** The zones of the base the reactions go on. */
  zones: { send: "Отправить на согласование", sendFrame: L.form.ids.send, newRequest: "+ Новая заявка" },
  /** The goal checks added to «Заявка отправлена». */
  checks: [
    { title: "Город — Казань", field: "Город", option: "Казань" },
    { title: "Транспорт — поезд", field: "Транспорт", option: "Поезд" },
    { title: "Гостиница нужна", field: "Нужна гостиница", value: true },
    { title: "Отъезд 12.01.2027", field: "Дата начала", text: "12.01.2027" },
    { title: "Возврат 16.01.2027", field: "Дата окончания", text: "16.01.2027" },
  ],
};
