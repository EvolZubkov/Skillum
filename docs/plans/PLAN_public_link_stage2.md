# План: публичная ссылка на тест, этап 2 — запись прохождений

Спецификация: [docs/specs/public-link/spec-stage2.md](../specs/public-link/spec-stage2.md).
Эскиз: [docs/wireframes/public-link-group.html](../wireframes/public-link-group.html).
Worktree: `test-builder-public-link-s2`, ветка `public-link-stage2` от `origin/main` (`53917bc1`).

**Цель:** прохождения по публичной ссылке записываются телеметрией с группой ссылки и анонимным
участником и видны в аналитике теста и вопроса-сценария.

**Исполнитель:** главная сессия, без субагентов. Новых зависимостей нет. Тесты — только целевые
(`npm test -- <путь>`), полный прогон не запускается.

## Карта файлов

| Файл | Что меняется |
| --- | --- |
| `shared/schema.ts` | `testPublicLinks.groupId`, `testPublicLinks.packageId` |
| `drizzle/0074_*.sql` + `drizzle/meta/*` | аддитивная миграция (`drizzle-kit generate`) |
| `server/storage/tests-repository.ts`, `server/storage.ts` | `upsertTestPublicLink` с группой и пакетом, `getTestPublicLinkByPackage` |
| `server/routes/public-link.ts` | группа в ответе и в выпуске, пакет ссылки, деактивация |
| `server/scorm/debug-player/public-package-cache.ts` | телеметрия в сборке, ключ с `packageId` |
| `server/routes/public-play.ts` | пакет ссылки, `learner_id` из `localStorage`, имя |
| `server/routes/scorm-telemetry.ts` | `start` для пакета ссылки |
| `client/src/features/tests/list/public-link-modal.tsx` | выбор группы, режим «Выпустить новую», предупреждение |
| тесты рядом с существующими | см. задачи |
| `docs/guides/test-authoring-guide.md` §15.3, `spec-stage2.md`, `docs/reports/ANALYSIS_*.md` | после приёмки |

## Задача 1. Схема и хранилище

- [x] В `testPublicLinks`: `groupId` (`group_id`, ссылка на `groups.id`, `onDelete: "set null"`) и
  `packageId` (`package_id`, ссылка на `scormPackages.id`, `onDelete: "set null"`)
  (порядок объявления таблиц проверить; при необходимости ссылка через функцию уже ленивая).
- [x] `npx drizzle-kit generate` → `0074_*.sql`; убедиться, что в нём только `ADD COLUMN` и `ADD CONSTRAINT`.
  Применить к dev-БД `npm run db:migrate` (аддитивная, безопасна для общей БД).
- [x] Хранилище: `upsertTestPublicLink(testId, token, createdBy, { groupId, packageId })`,
  `getTestPublicLinkByPackage(packageId)`; фасад `IStorage`.
- [x] Снимок схемы pglite для `test:it`, если тесты ссылки его используют (заметка о дрейфе снимка).

## Задача 2. API автора (`public-link.ts`)

- [x] `GET`: добавить `group` (имя по `groupId`, `null` если пусто или группа удалена) и `groups`
  (`storage.getGroups()` → `{ id, name }`, по имени).
- [x] `POST`: тело `{ groupId }`; нет группы → `400 { field: "groupId" }`. Деактивировать пакет
  прежней ссылки, завести `scorm_packages` (`testTitle`, `testMode`, `secretKey` 32 байта,
  `apiBaseUrl: ""`, `createdBy`), затем `upsert` с новым токеном, группой и пакетом.
- [x] `DELETE`: деактивировать пакет, удалить строку.
- [x] Тест: `tests/public-link-routes.test.ts` дополнить (400 без группы; выпуск заводит пакет;
  перевыпуск деактивирует прежний; выключение деактивирует; `GET` отдаёт группу и список).

## Задача 3. Сборка и раздача (`public-package-cache.ts`, `public-play.ts`)

- [x] `getPublicPackage(testId, key, { ttlMs, telemetry })`: `telemetry` — `{ packageId, secretKey }`
  (в пакет уходит с `apiBaseUrl: ""`) или `null`; ключ кеша вызывающий строит как `<packageId|nolog>:snap:<id>`.
- [x] `resolve`: если у ссылки есть `packageId` и пакет активен — сборка с телеметрией; нет пакета —
  как на этапе 1 (без записи). Пакет деактивирован — `404` (ссылка уже перевыпущена).
- [x] Страница `/p/:token`: `learner_id` из `localStorage["tb-public-learner"]`, иначе
  `crypto.randomUUID()` (запасной путь — `Math.random`), запись обратно; имя «Анонимный участник».
- [x] Тест: `tests/public-package-cache.test.ts` — телеметрия попадает в `test.json` пакета, разные
  `packageId` не делят кеш; страница содержит ключ `tb-public-learner`.

## Задача 4. Приём телеметрии (`scorm-telemetry.ts`)

- [x] В `start` до создания строки: `const link = await storage.getTestPublicLinkByPackage(pkg.id)`
  (ошибка чтения — как обычная телеметрия, с предупреждением в журнал).
- [x] Для ссылки: `userId: null`, `groupId: link.groupId`, `lmsUserName: null`,
  `participantKey: participantKey(lmsUserId, "public-link", "", "")` при непустом `lmsUserId`.
  `origin` остаётся `telemetry` (если владелец выберет `'public'` — отдельная задача по таблице
  из спецификации).
- [x] Тест маршрута телеметрии: строка пакета ссылки получает группу и псевдоним, `user_id` пуст;
  обычный пакет не меняется.

## Задача 5. Окно (`public-link-modal.tsx`)

- [x] По эскизу: состояние «выключена» — `Select` «Группа прохождений» (обязательное, с поиском),
  «Включить» недоступна без группы; «включена» — ссылка, «Копировать», группа только для чтения,
  новый текст; «Выпустить новую» переводит окно в режим выбора группы (подставлена текущая) с
  «Отмена» / «Выпустить»; ссылка без группы — `Banner` warning.
- [x] Мутация `POST` шлёт `{ groupId }`.
- [x] Тест: `client/src/features/tests/list/__tests__/public-link-modal.test.tsx` — недоступность
  без группы, тело запроса, режим перевыпуска, предупреждение.

## Задача 6. Проверка

- [x] `npm run check`; целевые тесты задач 2–5.
- [x] Приёмка в браузере: перезапустить `npm run dev` в worktree; под администратором включить
  ссылку теста «Сценарий» с группой; пройти тест по ссылке из двух разных профилей браузера
  (два контекста Playwright); в аналитике теста — два участника «Участник xxxxxxxx» при отборе по
  группе; на странице вопроса-сценария — два прогона, карта промахов и сцены по протоколу.
- [x] Скриншоты окна по эскизу (состояния 1, 3, 4).

## Задача 7. Документация (после приёмки)

- [x] Руководство §15.3: группа, запись прохождений, анонимный участник, перевыпуск, ограничения.
- [x] `spec-stage2.md`: статус «реализовано», расхождения с черновиком, если будут.
- [x] `docs/reports/ANALYSIS_*.md` (ROADMAP §0.0.5): новая строка «анонимное прохождение по
  публичной ссылке с записью в аналитику» в таблицах, где есть ряды о способах выдачи; только наша
  сторона.

Коммит — только по разрешению владельца.

## Задача 8. Группа необязательна (уточнение владельца 2026-12-22)

Задачи 3 и 4 делали группу обязательной; владелец уточнил: группу можно выбрать, создать новую
или не указывать.

- [x] `POST /api/tests/:id/public-link`: тело `{ groupId }`, `{ groupName }` или пустое; новая
  группа с совпадающим именем не создаётся, берётся существующая; `GET` отдаёт `recording`.
- [x] Окно: поле без звёздочки, заглушка «Без группы», пункт «Создать группу «…»», сброс выбора;
  «Включить» и «Выпустить» доступны без группы; ссылка этапа 1 узнаётся по `recording = false`.
- [x] Эскиз: состояния «Новая группа» и «Включена без группы», обновлённые преамбулы.
- [x] Тесты маршрута и окна; приёмка в браузере: создание группы из окна, ссылка без группы и
  запись прохождения по ней с пустой группой.
- [x] Документация: спецификация, руководство §15.3, строка матрицы.
