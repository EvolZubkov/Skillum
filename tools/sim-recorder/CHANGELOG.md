# Журнал изменений рекордера

Версии рекордера прохода ведутся отдельно от продукта: теги `sim-recorder/vX.Y.Z`. Файл пишет
`changelog.py`, руками его не правят.

## 1.0.0 (2026-12-25)

### Features

- выпуск на платформу флагом --publish, записи принимаются с 1.0.0 (Р35) (2026-12-25) [`3bc3f8e5`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/3bc3f8e54bc1c2188c30af485781792d8ab03079)
- раздача рекордера платформой (И2, Р11) (2026-12-25) [`b2855b0a`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/b2855b0a6a19111f3a334a921b300fd4e7154614)
- заголовок окна у кадра и запись .skrec (Р1 импорта) (2026-12-25) [`75ab04ac`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/75ab04ac122d9bcc6969a3b33f17b5152afabb2e)

### Documentation

- импорт записи в руководствах, спецификациях и анализах (Р34) (2026-12-25) [`a9288a44`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/a9288a44eac4977eac1c68abc5d6815a47c85bbb)
- прогоны Windows 100-200% на поставке 0.2.0 (2026-12-24) [`2a6b0035`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/2a6b00352f5aadef2281e0b28a4747c9a14146cf)
- строки порядка выпуска в пределах 120 знаков (2026-12-24) [`bd4765b1`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/bd4765b105ac60f11431b25d158954c85f67782e)
- рекордер в сравнительных анализах, ключ -R в порядке выпуска (2026-12-24) [`5deb2d79`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/5deb2d793922b79674af784a24258387099e82b7)

## 0.2.0 (2026-12-24)

### Features

- свои версии, журнал и выпуск рекордера; версия 0.2.0 (2026-12-24) [`a7d8cd32`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/a7d8cd3202ed60e0b044ea07bba3c2633d3aa020)
- урезанный режим Wayland и ярлык, который помнит папку (2026-12-24) [`c19624f4`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/c19624f4af146f5212d2e91f342336db4dbd4059)
- Р7 — руководство, переключение раскладки, приёмка без xdotool (2026-12-24) [`e6d55dcb`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/e6d55dcb8fccd9a59eff6a41864181fc27a7de1f)
- поставка (Р6) (2026-12-23) [`5c470702`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/5c4707026949a87aa7deba1e6fefdcfb02a6dab2)
- интерфейс Linux X11 (Р5) (2026-12-23) [`faaa7921`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/faaa7921eefae0cb146b13360839de24f60da17c)
- интерфейс Windows (Р4) (2026-12-23) [`6ece2af6`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/6ece2af6ec2f262434a0de8495b964966a251eaa)
- съёмка и ввод в Linux X11 (Р3) (2026-12-23) [`29f9acf9`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/29f9acf9cb3a1cb6286df3df3dc2b49b36e4d1d0)
- съёмка и ввод на Windows (Р2) (2026-12-23) [`a76ab750`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/a76ab7504e49fa07db68f2bd00e887d406798762)
- ядро рекордера прохода (Р1) (2026-12-23) [`bce22940`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/bce229407ff2449e50884d9e92c1cd610368c85f)

### Fixes

- без libXtst рекордер запускается и говорит об этом в выборе цели (2026-12-24) [`5c8442ad`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/5c8442ad69208d1f357c4a0ddf4d05a3aa5258d3)
- панель не уходит за край монитора, её перетаскивание не пишется кликом в ИС (2026-12-24) [`da7ddaaa`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/da7ddaaa8a8d5ab01be173f81285e1fb7e8e3457)
- первый кадр без гаснущего выбора цели, Esc выбора не в записи (2026-12-24) [`e358c165`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/e358c165deb314e1038b74c4a4cbb0b058bd827b)
- повтор изображения дописывает окна в описание кадра (2026-12-24) [`eb007ca3`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/eb007ca3eedf82609a3dbab18ba247cf90cbd05f)
- находки приёмки на Альт К 10.4 — Esc, пауза, ввод выбора цели (2026-12-24) [`db7a927a`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/db7a927ae2e60cb45e0636887dc03d355eca8e5a)
- прокрутка колесом снимает серию перекрывающихся кадров (2026-12-24) [`2019d518`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/2019d51804dc251f54998320da2bf1b43e1cea72)
- мигающий курсор больше не глушит сигнал «экран успокоился» (2026-12-23) [`c0b33f13`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/c0b33f13f1f15dee61adac42f9b75ecf59bc3b9b)

### Documentation

- итоговый отчёт приёмки (2026-12-24) [`289e4576`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/289e4576fd54ab3e63cca77226ed342b70a9a0b1)
- повтор на двух мониторах после ограничения перетаскивания (2026-12-24) [`7a18b5cd`](https://github.com/vvlad1973/Fullstack-MVP-testing/commit/7a18b5cdac1ff9377c14098cd6edc4b56d19337f)
