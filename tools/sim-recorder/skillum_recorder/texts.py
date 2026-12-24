"""Interface strings of the recorder and the formatting of numbers inside them.

Every string a user sees is built here, word for word as in the approved wireframe
``docs/wireframes/approved/sim-recorder.html``, so the native Windows and X11 layers draw
the same text and tests can check it against the wireframe.

Module: skillum_recorder.texts
"""

from __future__ import annotations

from typing import Dict, List, Sequence

MODE_WINDOW = "window"
MODE_REGION = "region"
MODE_SCREEN = "screen"

MODE_LABELS = {MODE_WINDOW: "Окно", MODE_REGION: "Область", MODE_SCREEN: "Весь экран"}

PICK_HINTS = {
    MODE_WINDOW: "Наведите курсор на окно и кликните",
    MODE_REGION: "Обведите область мышью",
    MODE_SCREEN: "Кликните по экрану, который нужно записывать",
}

TEXT_SWITCH = "Записывать набранный текст"
TEXT_SWITCH_DESC = "Пароли тоже попадут в запись. Вводите только тестовые данные."
TIMER_LABEL = "Снимок по таймеру"
TIMER_CHOICES = ((0, "Выключен"), (1000, "1 с"), (2000, "2 с"), (5000, "5 с"))

#: Recorder hotkeys: letter -> (combination, the action it performs, as a lowercase phrase).
HOTKEYS = {
    "S": ("Ctrl+Shift+Alt+S", "снять кадр"),
    "P": ("Ctrl+Shift+Alt+P", "поставить запись на паузу"),
    "T": ("Ctrl+Shift+Alt+T", "сменить цель"),
    "D": ("Ctrl+Shift+Alt+D", "закончить запись"),
}

WARNING_TAGS = {
    "obscured": "Окно перекрыто",
    "overflow": "Меню выходит за край записи",
    "black": "Окно снимается чёрным",
}


def plural(n: int, one: str, few: str, many: str) -> str:
    """Pick the Russian plural form for a number.

    Args:
        n: The number.
        one: Form for 1, 21, 31 ... (``кадр``).
        few: Form for 2-4, 22-24 ... (``кадра``).
        many: Form for 0, 5-20, 25-30 ... (``кадров``).

    Returns:
        The form, without the number.
    """
    n = abs(n)
    if n % 10 == 1 and n % 100 != 11:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many


def frames_count(n: int) -> str:
    """Return ``14 кадров``, ``1 кадр``, ``23 кадра``.

    Args:
        n: Number of frames.

    Returns:
        The number with the word.
    """
    return "%d %s" % (n, plural(n, "кадр", "кадра", "кадров"))


def clock(ms: int) -> str:
    """Format the panel timer: ``00:42``, ``12:05``, ``1:02:07``.

    Args:
        ms: Recording time in milliseconds.

    Returns:
        Minutes and seconds, with hours in front past one hour.
    """
    total = max(0, ms) // 1000
    hours, rest = divmod(total, 3600)
    minutes, seconds = divmod(rest, 60)
    if hours:
        return "%d:%02d:%02d" % (hours, minutes, seconds)
    return "%02d:%02d" % (minutes, seconds)


def duration(ms: int) -> str:
    """Format a duration for the "Saved" line: ``45 с``, ``3 мин 12 с``, ``1 ч 5 мин``.

    Args:
        ms: Duration in milliseconds.

    Returns:
        The duration in words.
    """
    total = max(0, ms) // 1000
    hours, rest = divmod(total, 3600)
    minutes, seconds = divmod(rest, 60)
    if hours:
        return "%d ч %d мин" % (hours, minutes)
    if minutes:
        return "%d мин %d с" % (minutes, seconds)
    return "%d с" % seconds


def file_size(size: int) -> str:
    """Format a file size: ``820 КБ``, ``6,4 МБ``.

    Args:
        size: Size in bytes.

    Returns:
        The size with a unit; megabytes with one decimal and a comma.
    """
    if size < 1024 * 1024:
        return "%d КБ" % max(1, round(size / 1024))
    return ("%.1f МБ" % (size / (1024 * 1024))).replace(".", ",")


def frame_ranges(ids: Sequence[int]) -> str:
    """Join frame ids into ranges: ``3, 15–17``.

    Args:
        ids: Frame ids in any order.

    Returns:
        Ranges joined with commas; an en dash inside a range.
    """
    numbers = sorted(set(ids))
    parts: List[str] = []
    start = prev = None
    for n in numbers + [None]:
        if start is None:
            start = prev = n
        elif n is not None and n == prev + 1:
            prev = n
        else:
            parts.append(str(start) if start == prev else "%d–%d" % (start, prev))
            start = prev = n
    return ", ".join(parts)


def _frames_phrase(ids: Sequence[int], one: str, many: str) -> str:
    if len(set(ids)) == 1:
        return "Кадр %s %s." % (frame_ranges(ids), one)
    return "Кадры %s %s." % (frame_ranges(ids), many)


def warning_lines(active: Dict[str, Sequence[int]]) -> List[str]:
    """Return the tooltip lines of the warning tag, one per active kind.

    Args:
        active: Kind -> ids of affected frames, kinds in display order.

    Returns:
        The lines.
    """
    lines = []
    for kind, ids in active.items():
        if kind == "obscured":
            lines.append("Поверх записи лежит другое окно. "
                         + _frames_phrase(ids, "помечен как перекрытый", "помечены как перекрытые"))
        elif kind == "overflow":
            lines.append("Всплывающее окно выходит за край записи. "
                         + _frames_phrase(ids, "снят не целиком", "сняты не целиком"))
        elif kind == "black":
            lines.append("Окно снимается чёрным: системный снимок его не видит. "
                         + _frames_phrase(ids, "чёрный", "чёрные"))
    return lines


def busy_banner(letters: Sequence[str]) -> Dict[str, str]:
    """Return the title and description of the "hotkeys taken" banner (state 1a).

    Args:
        letters: Letters of the taken hotkeys, from :data:`HOTKEYS`.

    Returns:
        ``{"title": ..., "desc": ...}``.
    """
    ordered = [k for k in HOTKEYS if k in letters]
    combos = [HOTKEYS[k][0] for k in ordered]
    if len(combos) == 1:
        title = "Сочетание %s занято другой программой" % combos[0]
    else:
        title = "Сочетания %s и %s заняты другой программой" % (", ".join(combos[:-1]), combos[-1])
    actions = [HOTKEYS[k][1] for k in ordered]
    joined = actions[0] if len(actions) == 1 else "%s и %s" % (", ".join(actions[:-1]), actions[-1])
    return {"title": title, "desc": joined[0].upper() + joined[1:] + " можно кнопками панели записи."}


def layout_banner(toggle: str) -> Dict[str, str]:
    """Return the state 1a banner when the layout switch eats a hotkey modifier.

    Args:
        toggle: The switching pair, ``Alt+Shift``, ``Ctrl+Shift`` or ``Ctrl+Alt``.

    Returns:
        ``{"title": ..., "desc": ...}``.
    """
    return {
        "title": "%s переключает раскладку, поэтому сочетания Ctrl+Shift+Alt не работают" % toggle,
        "desc": "Снимать кадр, ставить на паузу, менять цель и заканчивать запись можно кнопками панели записи.",
    }


#: The state 1a banner when the system gives no mouse and keyboard (no XRecord, Linux X11).
NO_INPUT_BANNER = {
    "title": "Мышь и клавиатура не записываются",
    "desc": "В системе нет расширения XRecord (библиотека libXtst). Кадры снимаются по сигналам «Экран успокоился» "
            "и «Таймер» и кнопкой «Снять» на панели записи.",
}


def layout_notice_terminal(toggle: str) -> str:
    """Return the terminal-mode notice when the layout switch eats a hotkey modifier."""
    return ("%s переключает раскладку, поэтому сочетания Ctrl+Shift+Alt не работают. "
            "Цель выбирается и запись заканчивается клавишей Enter в терминале." % toggle)


def saving_line(frames: int) -> str:
    """Return ``Сохраняю запись: 23 кадра``."""
    return "Сохраняю запись: " + frames_count(frames)


def saved_line(frames: int, duration_ms: int, size: int) -> str:
    """Return ``23 кадра · 3 мин 12 с · 6,4 МБ``."""
    return " · ".join((frames_count(frames), duration(duration_ms), file_size(size)))


def no_space_reason(needed: int) -> str:
    """Return ``На диске не хватает места: нужно 6,4 МБ``."""
    return "На диске не хватает места: нужно " + file_size(needed)


def no_access_reason(folder: str) -> str:
    """Return ``Нет доступа к папке «…»``."""
    return "Нет доступа к папке «%s»" % folder


def write_failed_reason(detail: str) -> str:
    """Return ``Не удалось записать файл: <причина системы>``."""
    return "Не удалось записать файл: " + detail


def kept_line(frames: int) -> str:
    """Return ``23 кадра остались в папке записи`` (``1 кадр остался``)."""
    verb = "остался" if plural(frames, "1", "2", "5") == "1" else "остались"
    return "%s %s в папке записи" % (frames_count(frames), verb)
