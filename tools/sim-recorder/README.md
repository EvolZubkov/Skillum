# Рекордер прохода

Программа на машине автора сценария «Сценарий в ИС»: записывает проход задания в окне информационной системы и
собирает `<имя>.skrec` — кадры без потерь, клики, клавиши управления, прокрутку и всплывающие окна ИС.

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
| `style.py` | Значения токенов ДС: шрифты, цвета, радиусы, отступы |
| `layout.py` | Раскладка окон рекордера по эскизу: прямоугольники, тексты, зоны клика |
| `gui.py` | Контроллер интерфейса: модель, запись и окна платформы вместе |
| `config.py` | Настройки пользователя и папка записей |
| `app.py` | Запись целиком и терминальный режим |
| `cli.py` | Командная строка |
| `geometry.py` | Кадр по стеку окон: окна семьи, `overflow`, `obscured`, `--grow`; место панели вне цели и закраска окон рекордера в кадре (X11) |
| `ttf.py` | Чтение шрифта TrueType системы и растеризация глифов со сглаживанием (X11) |
| `raster.py` | Рисование на чистом Python: сглаженные фигуры, тень, текст; пиксели для `XPutImage` (X11) |
| `backends/win32.py` | Windows: съёмка GDI, семья окон, перехват ввода, горячие клавиши |
| `backends/winrules.py` | Правила Windows без системы: имена клавиш, вид окна |
| `backends/winui.py` | Окна Windows: выбор цели, плавающая панель, рамка записи |
| `backends/gdiplus.py` | Рисование через GDI+: сглаженные фигуры, тени, текст |
| `backends/x11.py` | Linux X11: съёмка корневого окна, семья окон по EWMH, XRecord, горячие клавиши |
| `backends/x11rules.py` | Правила X11 без системы: имена клавиш, знаки, уровни, вид окна |
| `backends/x11ui.py` | Окна X11: выбор цели, плавающая панель и полоска, рамка записи |
| `backends/xlib.py` | Объявления `libX11`, `libXtst`, `libXrandr` |
| `backends/fake.py` | Поддельный источник для тестов и демонстраций |
| `__main__.py` | Точка входа; без консоли (`pythonw.exe`) пишет вывод в `recorder.log` рядом с настройками и показывает сбой окном сообщения |
| `build.py` (рядом с пакетом) | Сборка поставки: `recorder.pyz`, ярлык Linux, урезанный embeddable Python для Windows |
| `changelog.py` (рядом с пакетом) | Журнал изменений рекордера `CHANGELOG.md` из `git log` между тегами `sim-recorder/vX.Y.Z` |

## Запуск

```text
npm run sim:recorder:test                             тесты на текущем Python
py -V:3.9 tools/sim-recorder/run_tests.py             тесты на Python 3.9
cd tools/sim-recorder
python -m skillum_recorder --fake examples/fake-walkthrough.json --out <папка> --no-gui
python -m skillum_recorder --recover --out <папка>    собрать бандлы из незавершённых записей
python -m skillum_recorder [--region | --screen] [--grow]  запись с интерфейсом, Windows и Linux X11
python -m skillum_recorder --no-gui [--screen] [--grow]   терминальный режим, Windows и Linux X11
```

На Windows рекордер открывает выбор цели поверх застывшего экрана, затем плавающую панель записи. Панель и рамка
записи скрыты от съёмки (`WDA_EXCLUDEFROMCAPTURE`, Windows 10 версии 2004 и новее). В терминальном режиме цель
выбирается указателем: наведите его на окно ИС и нажмите Enter в терминале или Ctrl+Shift+Alt+S;
Ctrl+Shift+Alt+D или Enter заканчивает запись. Перехват ввода не видит окна, запущенные от администратора, если
рекордер запущен без прав администратора.

В Linux нужен сеанс X11 («Plasma» на экране входа Альт). Интерфейс тот же, но окно X11 нельзя скрыть от съёмки,
поэтому панель стоит вне цели: вверху экрана, иначе внизу, иначе рядом с целью. Если места нет, в том числе при
записи всего экрана, панель сворачивается в полоску у верхнего края. Место окон рекордера, если они всё же лежат над
кадром, закрашивается тем же местом предыдущего кадра. Рамка записи рисуется снаружи цели, у всего экрана её нет.

Окна рисует сам рекордер на Python и выводит через `XPutImage`, без cairo и Xft. Текст берётся из шрифта TrueType
системы: DejaVu Sans есть на Альт Рабочая станция К всегда (первым берётся DejaVu Sans Condensed, по ширине оно
совпадает с эскизом), подходят и Liberation Sans, Noto Sans, PT Sans.
Без них текст рисуется растровыми шрифтами X, без сглаживания. Без композитора (эффекты KWin выключены) панель
квадратная, без тени, а рамка сплошная.

Без библиотеки `libXtst` (XRecord) рекордер снимает кадры без мыши и клавиатуры и говорит об этом при запуске.
В сеансе Wayland рекордер работает в урезанном режиме и только из терминала: весь экран снимает системная утилита
KDE `spectacle`, мышь и клавиатура не записываются, Enter или Ctrl+C заканчивают запись. Запущенный ярлыком, рекордер
объясняет это окном `kdialog` и закрывается. Нет `spectacle` — рекордер советует перейти в сеанс «Plasma».

## Поставка

```text
npm run sim:recorder:build                            всё в out/sim-recorder/
npm run sim:recorder:build -- --publish               то же и копия на платформу, в server/assets/sim-recorder/
python tools/sim-recorder/build.py --no-win           только recorder.pyz и ярлык Linux
python tools/sim-recorder/build.py --embed <папка>    embeddable уже распакован, без скачивания
```

| Файл | Для кого | Как запустить |
| --- | --- | --- |
| `recorder.pyz` | Linux, Windows с Python 3.9 и новее | `python3 recorder.pyz` |
| `skillum-recorder.desktop` | Linux | Положить в одну папку с `recorder.pyz` и открыть; KDE спросит, доверять ли ярлыку. После первого запуска ярлык помнит папку, копию можно положить на рабочий стол |
| `skillum-recorder-win-X.Y.Z.zip` | Windows без Python | Распаковать в любую папку, запустить `record.cmd` |
| `manifest.json` | Платформа | Версия рекордера, формат записи, у каждого файла система, размер и SHA-256 |

Embeddable Python 3.15 (amd64) берётся через Python Install Manager (`py install --target`), который проверяет
подпись индекса python.org, и кладётся в `out/sim-recorder/cache/`. Сборка для Windows поэтому идёт на Windows.

Урезание выводится из импортов: сам embeddable импортирует все модули рекордера и все модули, названные в его
операторах импорта, в том числе внутри функций, и отложенные импорты Python 3.15. Остаётся то, что попало в
`sys.modules`, целыми пакетами верхнего уровня, плюс `encodings`. Модули, которые спецификация убирает, хотя
стандартная библиотека подхватывает их при наличии (`_hashlib`, `_ssl`, `_sqlite3`, `_decimal`, `_lzma`, `_bz2`,
`_zstd`), отбрасываются. DLL остаются, если их импортирует оставленный модуль. В конце урезанная среда ещё раз
импортирует все модули рекордера, и сборка падает, если какой-то не загрузился.

Дымовой прогон собранной поставки — те же приёмочные проходы с ключом `--dist`:

```text
python acceptance/win_gui_walkthrough.py <папка> --dist <распакованный skillum-recorder>
docker exec simrec-kde python3 /w/tools/sim-recorder/acceptance/x11_gui_walkthrough.py /tmp/r6 --dist /w/out/sim-recorder/recorder.pyz
```

На Windows поставка запускается без Python в `PATH` и без переменных `PYTHON*`. Файл `python315._pth` и так
отгораживает её от установленного Python и реестра.

## Выпуск

У рекордера свой номер версии, свои теги и свой журнал, независимые от продукта (спецификация, раздел 3, «Версии
и выпуск»). Ради рекордера продукт не выпускается. Версия рекордера — `__version__` в
`skillum_recorder/__init__.py`: третья цифра растёт с исправлениями, вторая с новыми возможностями без смены
формата, первая с новым форматом бандла. `FORMAT_VERSION` меняется только при несовместимой правке схемы и
только вместе с первой цифрой.

Рекордер раздаёт сама платформа (план импорта записи, решение 9): файлы выпуска и манифест лежат в репозитории в
`server/assets/sim-recorder/` и входят в сборку продукта, сервер отдаёт их автору сценария через
`GET /api/sim-recorder` и `GET /api/sim-recorder/files/:name`. На внешние ресурсы рекордер не выкладывается: релиза
на GitHub нет, выпуск 0.2.0 там каналом для авторов больше не служит. Новый рекордер доходит до авторов со следующим
выпуском продукта.

Порядок выпуска, на `main`:

1. Поднять `__version__` в `skillum_recorder/__init__.py`.
2. Закоммитить: `chore(sim-recorder): версия X.Y.Z`.
3. С разрешения владельца поставить тег `sim-recorder/vX.Y.Z` на этот коммит и отправить его:
   `git push origin sim-recorder/vX.Y.Z`.
4. Записать журнал: `npm run sim:recorder:changelog` пишет `tools/sim-recorder/CHANGELOG.md`, закоммитить его как
   `chore(sim-recorder): журнал X.Y.Z`. Коммиты типа `chore` в журнал не попадают.
5. Собрать поставку и положить её на платформу, на Windows: `npm run sim:recorder:build -- --publish`. Сборка идёт в
   `out/sim-recorder/`, затем `recorder.pyz`, `skillum-recorder.desktop`, `skillum-recorder-win-X.Y.Z.zip` и
   `manifest.json` копируются в `server/assets/sim-recorder/`; файлы прежнего выпуска оттуда удаляются.
6. Закоммитить `server/assets/sim-recorder/`: `chore(sim-recorder): поставка X.Y.Z на платформе`.
7. Проверить в браузере: стартовый экран нового сценария предлагает «Скачать рекордер для Windows» с новой версией,
   «Справка › Рекордер прохода…» показывает все три файла, скачанный архив совпадает с манифестом.

Архив для Windows (около 5 МБ) коммитится с каждым выпуском: выпуски редкие, старый файл заменяется новым.

Версия стоит только в имени архива для Windows. `recorder.pyz` не переименовывается: ярлык Linux ищет файл с этим
именем. `changelog.py --next X.Y.Z --print` показывает будущий раздел журнала до тега. Генератор журнала продукта
берёт только теги вида `vX.Y.Z`, теги рекордера он пропускает.

## Приёмка на Windows

```text
python acceptance/win_walkthrough.py <папка> [--grow | --screen]
```

Около 30 секунд драйвер управляет мышью и клавиатурой: проходит стенд `acceptance/win_fixture.py` (tkinter, только
для приёмки, в поставку не входит) и проверяет бандл. Ввод идёт, только пока стенд в фокусе; иначе прогон
останавливается.

```text
python acceptance/win_gui_walkthrough.py <папка> [--keep]
python acceptance/win_render_states.py <снимки эскиза> <папка> [масштаб]
```

Первая команда около минуты проходит интерфейс так же, как автор: выбор окна, области и экрана, кнопки панели,
перетаскивание, «Сменить цель», «Готово», Esc. Затем проверяет, что панели и рамки нет ни в одном кадре. Вторая
рисует все 12 состояний кодом рекордера рядом со снимками эскиза. Результаты приёмки этапа Р4:
[sim-recorder-r4-acceptance.md](../../docs/reports/sim-recorder-r4-acceptance.md).

## Тестовый рабочий стол Linux

`test-desktop/` — образ Альт p10 с KDE Plasma 5 в сеансе X11 на TigerVNC:

```text
docker build -t sim-recorder-alt-kde:p10 tools/sim-recorder/test-desktop
docker run --rm -v <репозиторий>:/w -w /w sim-recorder-alt-kde:p10 python3 tools/sim-recorder/run_tests.py
docker run -d --name simrec-kde -v <репозиторий>:/w sim-recorder-alt-kde:p10          сеанс KWin на :1
docker exec simrec-kde python3 /w/tools/sim-recorder/acceptance/x11_walkthrough.py /tmp/r3 [--grow | --screen]
docker exec simrec-kde python3 /w/tools/sim-recorder/acceptance/x11_gui_walkthrough.py /tmp/r5 [--keep]
docker exec simrec-kde python3 /w/tools/sim-recorder/acceptance/x11_render_states.py <снимки эскиза> <папка>
```

Прогон `x11_gui_walkthrough.py` проходит интерфейс X11 так же, как Windows: окно, область, весь экран с полоской.
Мышь и клавиатуру проходы ведут через XTest (`acceptance/xtest_driver.py`, `libXtst`), `xdotool` не нужен, поэтому
те же проходы идут и на чистой машине. Если раскладка переключается парой модификаторов
(`setxkbmap -layout us,ru -option grp:alt_shift_toggle`), сочетания Ctrl+Shift+Alt не нажать: проход с окнами
нажимает кнопки панели, терминальный выбирает цель и заканчивает запись клавишей Enter.
`x11_render_states.py` рисует 12 состояний кодом X11 рядом со снимками эскиза.

Рабочий стол виден по VNC на порту 5901 контейнера, если его опубликовать (`-p 5901:5901`).
