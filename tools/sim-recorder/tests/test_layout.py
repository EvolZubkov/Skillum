"""Tests of the layout of the recorder windows against the approved wireframe.

The platform-free part uses a measure of 7 pixels per character: it checks the texts
word for word, their order, the kinds of buttons and the spacing of the design system.
On Windows the GDI+ measure is compared with the sizes the browser computed for the
wireframe (``docs/wireframes/approved/sim-recorder.html``).

Module: tests.test_layout
"""

from __future__ import annotations

import sys
import unittest

from skillum_recorder import layout as L
from skillum_recorder import style as S
from skillum_recorder.ui_model import Settings, UiModel


def mono(text: str, role: str) -> float:
    return 7.0 * len(text)


def recording() -> UiModel:
    m = UiModel(Settings())
    m.target_chosen(0)
    m.progress(14, 42000)
    return m


def boxes(scene: L.Scene, color: str):
    return [i for i in scene.items if isinstance(i, L.Box) and i.fill == color]


class PanelTest(unittest.TestCase):
    def test_recording_texts_and_buttons(self) -> None:
        scene = L.panel(mono, recording().view(0))
        self.assertEqual(scene.texts(), ["Запись 00:42", "14 кадров", "Снять", "Пауза", "Сменить цель", "Готово"])
        self.assertEqual([h.id for h in scene.hits], ["snap", "pause", "target", "done"])
        done = scene.find("done")
        self.assertEqual(len(boxes(scene, S.COLORS["accent"])), 1)
        primary = boxes(scene, S.COLORS["accent"])[0]
        self.assertEqual(primary.rect, done.rect)
        self.assertEqual(done.rect[2], 7 * 6 + 2 * (S.BUTTON_PAD + S.BUTTON_BORDER))
        self.assertEqual(done.rect[3], S.BUTTON_H)

    def test_card_spacing(self) -> None:
        scene = L.panel(mono, recording().view(0))
        card = scene.items[0]
        self.assertTrue(card.shadow)
        self.assertEqual(card.radius, S.CARD_RADIUS)
        self.assertEqual(scene.anchor, (L.SHADOW_MARGIN, L.SHADOW_MARGIN))
        self.assertEqual(scene.card[1], S.BUTTON_H + 2 * (S.CARD_PAD + S.CARD_BORDER))
        snap = scene.find("snap")
        tag_right = max(i.rect[0] + i.rect[2] for i in scene.items if isinstance(i, L.Text) and i.text == "14 кадров")
        self.assertEqual(snap.rect[0] - tag_right, S.CARD_GAP)

    def test_paused_snap_is_disabled(self) -> None:
        m = recording()
        m.pause()
        scene = L.panel(mono, m.view(0))
        self.assertEqual(scene.texts()[:3], ["Пауза 00:42", "14 кадров", "Снять"])
        self.assertFalse(scene.find("snap").enabled)
        self.assertIsNone(scene.hit(scene.find("snap").rect[0] + 1, scene.find("snap").rect[1] + 1))
        self.assertIn("Продолжить", scene.texts())

    def test_warning_tooltip_keeps_the_card_in_place(self) -> None:
        m = recording()
        m.update_warnings(0, {"obscured": [15, 16, 17]})
        plain = L.panel(mono, m.view(0))
        hovered = L.panel(mono, m.view(0), "warning")
        self.assertIn("Окно перекрыто", plain.texts())
        self.assertGreater(len(hovered.texts()), len(plain.texts()))
        self.assertEqual(plain.card, hovered.card)
        card = hovered.items[0]
        self.assertEqual((card.rect[0], card.rect[1]), hovered.anchor)

    def test_saved_and_failed(self) -> None:
        m = recording()
        m.done()
        m.saved("запись-2026-12-23-1405.recording.zip", 23, 192000, 6710886)
        scene = L.panel(mono, m.view(0))
        self.assertEqual(scene.texts(), ["Сохранено", "запись-2026-12-23-1405.recording.zip", "23 кадра · 3 мин 12 с · 6,4 МБ",
                                         "Показать в папке", "Новая запись", "Закрыть"])
        self.assertEqual(boxes(scene, S.COLORS["accent"])[0].rect, scene.find("folder").rect)

    def test_strip(self) -> None:
        m = UiModel(Settings(), strip_for_screen=True)
        m.select_mode("screen")
        m.target_chosen(0)
        m.progress(3, 72000)
        scene = L.panel(mono, m.view(10))
        self.assertEqual(scene.texts(), ["01:12"])
        self.assertEqual(scene.height, S.TAG_H)


class PickBarTest(unittest.TestCase):
    def test_modes_and_hint(self) -> None:
        scene = L.pick_bar(mono, UiModel(Settings()).view(0))
        self.assertEqual(scene.texts(), ["Окно", "Область", "Весь экран", "Параметры", "Отмена",
                                         "Наведите курсор на окно и кликните"])
        self.assertEqual([h.id for h in scene.hits], ["mode:window", "mode:region", "mode:screen", "params", "cancel"])

    def test_busy_banner_replaces_the_hint(self) -> None:
        texts = L.pick_bar(mono, UiModel(Settings(), busy_hotkeys=["S", "D"]).view(0)).texts()
        self.assertIn("Сочетания Ctrl+Shift+Alt+S и Ctrl+Shift+Alt+D заняты другой программой", texts)
        self.assertNotIn("Наведите курсор на окно и кликните", texts)

    def test_parameters(self) -> None:
        m = UiModel(Settings())
        m.toggle_params()
        scene = L.pick_bar(mono, m.view(0))
        self.assertNotIn("Пароли тоже попадут в запись. Вводите только тестовые данные.", " ".join(scene.texts()))
        self.assertEqual([h.id for h in scene.hits][5:], ["text", "timer:0", "timer:1000", "timer:2000", "timer:5000"])
        cards = [i for i in scene.items if isinstance(i, L.Box) and i.shadow and i.radius == S.CARD_RADIUS]
        self.assertEqual(cards[1].rect[2], S.PARAMS_WIDTH)
        m.set_text(True)
        joined = " ".join(L.pick_bar(mono, m.view(0)).texts())
        self.assertIn("Пароли тоже попадут в запись.", joined)


@unittest.skipUnless(sys.platform == "win32", "GDI+ measure")
class WireframeSizesTest(unittest.TestCase):
    """Sizes of the browser rendering of the approved wireframe, CSS pixels at scale 1."""

    def setUp(self) -> None:
        from skillum_recorder.backends import gdiplus

        self.m = gdiplus.measurer(1.0)

    def assertNear(self, ours: float, theirs: float, tolerance: float = 0.5) -> None:
        self.assertLessEqual(abs(ours - theirs), tolerance, "%.2f vs %.2f" % (ours, theirs))

    def test_recording_card(self) -> None:
        scene = L.panel(self.m, recording().view(0))
        # The browser kerns "Го" in "Готово", GDI+ does not: 1.6 px.
        self.assertNear(scene.card[0], 506.56, 2.0)
        self.assertNear(scene.card[1], 66)
        self.assertNear(scene.find("snap").rect[2], 61.17)
        self.assertNear(scene.find("pause").rect[2], 61.75)

    def test_picker_cards(self) -> None:
        m = UiModel(Settings())
        scene = L.pick_bar(self.m, m.view(0))
        self.assertNear(scene.card[0], 443.69)
        self.assertNear(scene.card[1], 70)
        self.assertNear(scene.find("mode:region").rect[2], 70.19)
        m.toggle_params()
        m.set_text(True)
        cards = [i for i in L.pick_bar(self.m, m.view(0)).items if isinstance(i, L.Box) and i.shadow and i.radius == S.CARD_RADIUS]
        self.assertNear(cards[1].rect[2], 362)
        self.assertNear(cards[1].rect[3], 163)

    def test_banner(self) -> None:
        scene = L.pick_bar(self.m, UiModel(Settings(), busy_hotkeys=["S", "D"]).view(0))
        banner = [i for i in scene.items if isinstance(i, L.Box) and i.fill == S.COLORS["banner-bg"]][0]
        self.assertNear(banner.rect[2], 449.17)
        self.assertNear(banner.rect[3], 53)


if __name__ == "__main__":
    unittest.main()
