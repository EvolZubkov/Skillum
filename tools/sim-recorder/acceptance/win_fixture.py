"""A small information system for the Windows acceptance run of the recorder.

It has what a walkthrough of a real system has, with content we control: a native menu
bar (``#32768`` menus), the native "Save as" dialog (``#32770``), a drop-down list (a popup
window of its own), a text field, a button and a list that scrolls with the wheel. With ``--toast`` it is instead a foreign
"notification" that lies over another window; with ``--fullscreen`` it covers its monitor,
so that a recording of the whole screen shows nothing but the fixture.

The window reports the screen positions of its controls into a JSON file, in physical
pixels, so the driver can click them at any display scale.

Not part of the recorder package: tkinter is used only here.

Module: acceptance.win_fixture
"""

from __future__ import annotations

import argparse
import ctypes
import json
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

TITLE = "Стенд рекордера"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--report", required=True, help="JSON file for control positions")
    parser.add_argument("--toast", action="store_true", help="be a topmost notification instead")
    parser.add_argument("--fullscreen", action="store_true", help="cover the whole monitor (the screen target)")
    parser.add_argument("--x", type=int, default=200)
    parser.add_argument("--y", type=int, default=200)
    args = parser.parse_args()
    ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    root = tk.Tk()
    if args.toast:
        root.title("Уведомление")
        root.overrideredirect(True)
        root.attributes("-topmost", True)
        root.geometry("+%d+%d" % (args.x, args.y))
        tk.Label(root, text="Новое сообщение", bg="#334", fg="white", padx=40, pady=30, font=("Segoe UI", 14)).pack()
        root.after(300, lambda: report(root, args.report, {}))
        root.mainloop()
        return
    root.title(TITLE)
    root.geometry("+%d+%d" % (args.x, args.y))
    if args.fullscreen:
        root.attributes("-fullscreen", True)
    menubar = tk.Menu(root)
    file_menu = tk.Menu(menubar, tearoff=False)
    file_menu.add_command(label="Открыть…")
    file_menu.add_command(label="Сохранить как…", command=lambda: filedialog.asksaveasfilename(parent=root, title="Сохранить как"))
    file_menu.add_separator()
    file_menu.add_command(label="Выход", command=root.destroy)
    menubar.add_cascade(label="Файл", menu=file_menu)
    root.config(menu=menubar)
    frame = ttk.Frame(root, padding=24)
    frame.pack(fill="both", expand=True)
    ttk.Label(frame, text="Фамилия").grid(row=0, column=0, sticky="w")
    entry = ttk.Entry(frame, width=30)
    entry.grid(row=0, column=1, pady=8)
    ttk.Label(frame, text="Отдел").grid(row=1, column=0, sticky="w")
    combo = ttk.Combobox(frame, values=["Бухгалтерия", "Склад", "Продажи"], state="readonly", width=28)
    combo.grid(row=1, column=1, pady=8)
    button = ttk.Button(frame, text="Сохранить", command=lambda: messagebox.showinfo("Готово", "Карточка сохранена", parent=root))
    button.grid(row=2, column=1, sticky="e", pady=16)
    journal = tk.Listbox(frame, height=12, width=48, activestyle="none")
    for number in range(1, 61):
        journal.insert("end", "Документ № %d от 23.12.2026" % number)
    journal.grid(row=3, column=0, columnspan=2, sticky="we", pady=8)

    def controls() -> dict:
        def centre(widget: tk.Widget) -> list:
            return [widget.winfo_rootx() + widget.winfo_width() // 2, widget.winfo_rooty() + widget.winfo_height() // 2]

        return {
            "entry": centre(entry),
            "combo": centre(combo),
            "button": centre(button),
            "list": centre(journal),
            # The menu bar is not a Tk widget: "Файл" is its first item, at the top left of the client area.
            "menu": [root.winfo_rootx() + 24, root.winfo_rooty() - 12],
        }

    root.after(500, lambda: report(root, args.report, controls()))
    root.mainloop()


def report(root: tk.Tk, path: str, controls: dict) -> None:
    hwnd = ctypes.windll.user32.GetAncestor(root.winfo_id(), 2)
    with open(path, "w", encoding="utf-8") as stream:
        json.dump({"hwnd": hwnd, "controls": controls}, stream)


if __name__ == "__main__":
    main()
