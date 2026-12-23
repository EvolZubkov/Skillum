# Рекордер прохода

Программа на машине автора сценария «Сценарий в ИС»: записывает проход задания в окне информационной системы и
собирает `<имя>.recording.zip` — кадры без потерь, клики, клавиши управления, прокрутку и всплывающие окна ИС.

- Спецификация: [recorder.md](../../docs/specs/sim-scenario/recorder.md).
- Формат бандла: [recording.schema.json](../../docs/specs/sim-scenario/recording.schema.json).
- Эскиз интерфейса: [sim-recorder.html](../../docs/wireframes/approved/sim-recorder.html), карточки состояний —
  [recorder-screens.md](../../docs/specs/sim-scenario/recorder-screens.md).
- План: [PLAN_sim_recorder.md](../../docs/plans/PLAN_sim_recorder.md).

Только стандартная библиотека Python 3.9 и новее, внешних пакетов нет.

## Устройство

| Модуль | Что делает |
| --- | --- |
| `png.py` | Кодировщик PNG без потерь на `zlib` |
| `frames.py` | Модель кадра и отбор кадров: старт, «экран успокоился», таймер, кольцевой буфер |
| `keys.py` | Классификация клавиш: клавиши управления, серии текста, модификаторы |
| `journal.py` | Журнал записи: кадры без повторов, события |
| `bundle.py` | Рабочая папка, сборка бандла, восстановление после сбоя, имена |
| `session.py` | Сеанс записи: кадры и ввод на входе, журнал на выходе |
| `texts.py` | Все строки интерфейса и форматирование чисел |
| `ui_model.py` | Автомат 11 состояний интерфейса |
| `config.py` | Настройки пользователя и папка записей |
| `app.py` | Запись целиком и терминальный режим |
| `cli.py` | Командная строка |
| `geometry.py` | Кадр по стеку окон: окна семьи, `overflow`, `obscured`, `--grow` |
| `backends/win32.py` | Windows: съёмка GDI, семья окон, перехват ввода, горячие клавиши |
| `backends/winrules.py` | Правила Windows без системы: имена клавиш, вид окна |
| `backends/fake.py` | Поддельный источник для тестов и демонстраций |

## Запуск

```text
npm run sim:recorder:test                             тесты на текущем Python
py -V:3.9 tools/sim-recorder/run_tests.py             тесты на Python 3.9
cd tools/sim-recorder
python -m skillum_recorder --fake examples/fake-walkthrough.json --out <папка> --no-gui
python -m skillum_recorder --recover --out <папка>    собрать бандлы из незавершённых записей
python -m skillum_recorder --no-gui [--screen] [--grow]  запись на Windows
```

На Windows цель выбирается указателем: наведите его на окно ИС и нажмите Enter в терминале или Ctrl+Shift+Alt+S.
Ctrl+Shift+Alt+D или Enter заканчивает запись. Перехват ввода не видит окна, запущенные от администратора, если
рекордер запущен без прав администратора. Linux X11 появится на этапе Р3, панель записи — на этапе Р4.

## Приёмка на Windows

```text
python acceptance/win_walkthrough.py <папка> [--grow | --screen]
```

Около 30 секунд драйвер управляет мышью и клавиатурой: проходит стенд `acceptance/win_fixture.py` (tkinter, только
для приёмки, в поставку не входит) и проверяет бандл. Ввод идёт, только пока стенд в фокусе; иначе прогон
останавливается.

## Тестовый рабочий стол Linux

`test-desktop/` — образ Альт p10 с KDE Plasma 5 в сеансе X11 на TigerVNC:

```text
docker build -t sim-recorder-alt-kde:p10 tools/sim-recorder/test-desktop
docker run --rm -v <репозиторий>:/w -w /w sim-recorder-alt-kde:p10 python3 tools/sim-recorder/run_tests.py
```
