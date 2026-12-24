"""Tests of the interface state machine and its strings, against the approved wireframe.

Every literal string here is copied from ``docs/wireframes/approved/sim-recorder.html``.

Module: tests.test_ui_model
"""

from __future__ import annotations

import os
import unittest

from skillum_recorder import texts
from skillum_recorder.ui_model import (
    CLOSED, FAILED, PAUSED, PICK, RECORDING, SAVED, SAVING, Settings, UiModel,
)

WIREFRAME = os.path.join(
    os.path.dirname(__file__), "..", "..", "..", "docs", "wireframes", "approved", "sim-recorder.html"
)


class TextsTest(unittest.TestCase):
    def test_plural(self) -> None:
        self.assertEqual([texts.frames_count(n) for n in (1, 2, 5, 11, 14, 21, 23, 112)],
                         ["1 кадр", "2 кадра", "5 кадров", "11 кадров", "14 кадров", "21 кадр", "23 кадра", "112 кадров"])

    def test_clock_and_duration(self) -> None:
        self.assertEqual(texts.clock(42_000), "00:42")
        self.assertEqual(texts.clock(3_727_000), "1:02:07")
        self.assertEqual(texts.duration(192_000), "3 мин 12 с")
        self.assertEqual(texts.duration(45_000), "45 с")
        self.assertEqual(texts.duration(3_900_000), "1 ч 5 мин")

    def test_sizes_and_ranges(self) -> None:
        self.assertEqual(texts.file_size(int(6.4 * 1024 * 1024)), "6,4 МБ")
        self.assertEqual(texts.file_size(820 * 1024), "820 КБ")
        self.assertEqual(texts.frame_ranges([17, 15, 16, 3]), "3, 15–17")

    def test_kept_line(self) -> None:
        self.assertEqual(texts.kept_line(23), "23 кадра остались в папке записи")
        self.assertEqual(texts.kept_line(1), "1 кадр остался в папке записи")

    def test_strings_are_in_the_wireframe(self) -> None:
        with open(WIREFRAME, encoding="utf-8") as stream:
            html = stream.read()
        model = UiModel(Settings())
        strings = [texts.PICK_HINTS[m] for m in texts.PICK_HINTS] + list(texts.MODE_LABELS.values()) + [
            texts.TEXT_SWITCH, texts.TEXT_SWITCH_DESC, texts.TIMER_LABEL,
            *[label for _, label in texts.TIMER_CHOICES],
            texts.busy_banner(["S", "D"])["title"], texts.busy_banner(["S", "D"])["desc"],
            texts.warning_lines({"obscured": [15, 16, 17]})[0], texts.WARNING_TAGS["obscured"],
            texts.saving_line(23), texts.saved_line(23, 192_000, int(6.4 * 1024 * 1024)),
            texts.no_space_reason(int(6.4 * 1024 * 1024)), texts.kept_line(23),
        ]
        model.target_chosen(0)
        model.progress(14, 42_000)
        strings += [model.view(0)["tag"], model.view(0)["frames"]]
        strings += [label for _, label, _ in model.view(0)["buttons"]]
        for s in strings:
            self.assertIn(s, html, s)


class UiModelTest(unittest.TestCase):
    def test_pick_and_record(self) -> None:
        model = UiModel(Settings())
        view = model.view(0)
        self.assertEqual((view["state"], view["mode"], view["hint"]), (PICK, "window", "Наведите курсор на окно и кликните"))
        model.select_mode("region")
        self.assertEqual(model.view(0)["hint"], "Обведите область мышью")
        model.target_chosen(0)
        self.assertEqual(model.state, RECORDING)
        self.assertEqual(model.target, "region")

    def test_params(self) -> None:
        model = UiModel(Settings())
        model.toggle_params()
        params = model.view(0)["params"]
        self.assertIsNone(params["text_desc"])
        model.set_text(True)
        model.set_timer(2000)
        model.set_timer(3000)  # not a choice
        params = model.view(0)["params"]
        self.assertEqual(params["text_desc"], texts.TEXT_SWITCH_DESC)
        self.assertEqual([selected for _, _, selected in params["timer"]], [False, False, True, False])
        model.escape()
        self.assertFalse(model.params_open)
        model.escape()
        self.assertEqual(model.state, CLOSED)

    def test_busy_banner(self) -> None:
        view = UiModel(Settings(), busy_hotkeys=["D", "S"]).view(0)
        self.assertEqual(view["banner"]["title"], "Сочетания Ctrl+Shift+Alt+S и Ctrl+Shift+Alt+D заняты другой программой")
        single = texts.busy_banner(["P"])
        self.assertEqual(single, {"title": "Сочетание Ctrl+Shift+Alt+P занято другой программой",
                                  "desc": "Поставить запись на паузу можно кнопками панели записи."})

    def test_layout_switch_banner_wins_over_busy_hotkeys(self) -> None:
        view = UiModel(Settings(), busy_hotkeys=["D"], layout_toggle="Alt+Shift").view(0)
        self.assertEqual(view["banner"], {
            "title": "Alt+Shift переключает раскладку, поэтому сочетания Ctrl+Shift+Alt не работают",
            "desc": "Снимать кадр, ставить на паузу, менять цель и заканчивать запись можно кнопками панели записи.",
        })
        self.assertNotIn("banner", UiModel(Settings()).view(0))

    def test_no_input_banner_wins_over_the_others(self) -> None:
        view = UiModel(Settings(), busy_hotkeys=["D"], layout_toggle="Alt+Shift", no_input=True).view(0)
        self.assertEqual(view["banner"]["title"], "Мышь и клавиатура не записываются")
        self.assertIn("libXtst", view["banner"]["desc"])
        model = UiModel(Settings(), no_input=True)
        model.target_chosen(0)
        self.assertNotIn("banner", model.view(0))  # only while picking, as every state 1a variant

    def test_pause_and_change_target(self) -> None:
        model = UiModel(Settings())
        model.target_chosen(0)
        model.pause()
        view = model.view(0)
        self.assertEqual((view["state"], view["tag"][:5], view["buttons"][0][2], view["buttons"][1][1]),
                         (PAUSED, "Пауза", False, "Продолжить"))
        model.change_target()
        self.assertEqual(model.state, PICK)
        model.cancel()
        self.assertEqual(model.state, PAUSED)
        model.resume()
        model.change_target()
        model.target_chosen(10)
        self.assertEqual(model.state, RECORDING)

    def test_target_closed_pauses(self) -> None:
        model = UiModel(Settings())
        model.target_chosen(0)
        model.target_closed()
        self.assertEqual(model.state, PICK)
        model.target_chosen(5)
        self.assertEqual(model.state, PAUSED)

    def test_warning_holds_five_seconds(self) -> None:
        model = UiModel(Settings())
        model.target_chosen(0)
        model.update_warnings(1000, {"obscured": [15, 16]})
        model.update_warnings(1200, {"obscured": [17]})
        self.assertEqual(model.view(1200)["warning"]["lines"],
                         ["Поверх записи лежит другое окно. Кадры 15–17 помечены как перекрытые."])
        model.update_warnings(6000, {})
        self.assertIn("warning", model.view(6000))
        model.update_warnings(6300, {})
        self.assertNotIn("warning", model.view(6300))

    def test_strip(self) -> None:
        model = UiModel(Settings(mode="screen"), strip_for_screen=True)
        model.target_chosen(0)
        self.assertTrue(model.view(100)["strip"])
        model.strip_hover(100)
        self.assertFalse(model.view(3000)["strip"])
        self.assertTrue(model.view(3200)["strip"])
        windowed = UiModel(Settings(), strip_for_screen=True)
        windowed.target_chosen(0)
        self.assertFalse(windowed.view(100)["strip"])

    def test_save_flow(self) -> None:
        model = UiModel(Settings())
        model.target_chosen(0)
        model.progress(23, 192_000)
        model.done()
        self.assertEqual(model.view(0), {"state": SAVING, "line": "Сохраняю запись: 23 кадра"})
        model.failed(texts.no_space_reason(int(6.4 * 1024 * 1024)), 23)
        self.assertEqual(model.view(0)["line"], "23 кадра остались в папке записи")
        model.retry()
        model.saved("запись-2026-12-23-1405.recording.zip", 23, 192_000, int(6.4 * 1024 * 1024))
        view = model.view(0)
        self.assertEqual((view["state"], view["line"]), (SAVED, "23 кадра · 3 мин 12 с · 6,4 МБ"))
        model.new_recording()
        self.assertEqual(model.state, PICK)
        model.target_chosen(0)
        model.done()
        model.failed("x", 1)
        self.assertEqual(model.state, FAILED)
        model.close()
        self.assertEqual(model.state, CLOSED)


if __name__ == "__main__":
    unittest.main()
