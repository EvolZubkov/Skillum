# Удаление пользователя суперадминистратором: план реализации

> **Исполнение:** нативно, задача за задачей (superpowers:executing-plans), без субагентов. Шаги отмечаются
> чекбоксами (`- [ ]`). Коммит каждой задачи — только по явному разрешению владельца.

**Цель:** суперадминистратор удаляет учётку. Персональные данные стираются, владение переходит преемнику, прохождения
остаются в статистике обезличенными, удалённый больше нигде не показывается как пользователь.

**Архитектура:** строка `users` остаётся с тем же `id` (способ 1 дизайна). Статус `deleted`, колонка `deleted_at`,
имя заменяется постоянной подписью «Удалённый пользователь». Все ссылки на пользователя в схеме разнесены по
четырём видам в одном модуле. Тест полноты над `shared/schema.ts` не даёт новой колонке остаться без вида. Удаление
выполняется одной транзакцией в отдельном репозитории. Скрытие из списков и выбора людей — фильтр на сервере.

**Стек:** Express, Drizzle ORM, PostgreSQL, Vitest, pglite (`npm run test:it`), React 19, `@skillum/ui-kit`,
lucide-react. Новых зависимостей нет.

**Дизайн:** [docs/specs/2026-12-23-user-deletion-design.md](../specs/2026-12-23-user-deletion-design.md). Его
читают вместе с планом.

## Общие ограничения

- Право `users.delete` — только у суперадминистратора из `SUPERADMIN_EMAILS`. Оно
  стоит в `SUPERADMIN_ONLY`, у администратора его нет.
- Подпись на месте удалённого — ровно «Удалённый пользователь». Одна константа `DELETED_USER_LABEL` в `shared/`.
- Подтверждение — почта пользователя, у учётки без почты — имя. Кнопка «Удалить навсегда», пункт меню
  «Удалить пользователя».
- Время `deleted_at` ставит приложение, а не `DEFAULT now()`: сервер БД может жить в другом поясе.
- Журнал: `audit.userDelete(targetUserId, successorId, counts)` — без имени и почты.
- Организация, подразделение и должность в `users` остаются.
- Интерфейс — только `@skillum/ui-kit`; значки — только lucide-react; эскизы с преамбулами — до кода.
- Миграция — через `drizzle-kit generate`, не рукописная: рукописный файл мигратор не применяет.
- Полный прогон тестов — только с разрешения владельца; по ходу работы — `npm test -- <путь>`.

## Решения строителя, отличные от буквы дизайна

1. **Подпись хранится в `users.name`, а не выводится помощником на каждом экране.** Дизайн (раздел 9) отдал способ
   строителю и предложил общий помощник. Разведка нашла больше десяти мест, где имя достаётся из карты
   `id -> name`, а не из одной функции: рецензирование, владелец теста, гранты тем, аналитика, протокол попытки,
   выгрузки. Помощник пришлось бы вставить в каждое, и любое пропущенное показало бы пустую ячейку. Запись
   `DELETED_USER_LABEL` в `name` при удалении закрывает их все сразу. Это не персональные данные, а прохождения
   разных удалённых не сливаются: они различаются по `id`. Помощник `isDeletedUser` остаётся только для логики
   (скрыть из списков, отказать во входе), не для вывода имени.
2. **`scorm_attempts.lms_user_name` удалённого тоже получает подпись**, а не `NULL`. Иначе протокол попытки из LMS
   (`attempt-protocol.ts`, источник `scorm`) напечатал бы пустое «Участник». Остальные `lms_user_*` стираются, как
   в дизайне.
3. **Статус — значение текстовой колонки, а не перечисление в БД.** `users.status` — `text` с перечислением
   только в модели drizzle, поэтому новое значение миграции не требует. Миграция `0075` добавляет одну колонку
   `deleted_at`.

## Главное для проверки

Пять случаев, которые дизайн подразумевает, но легко упустить. Тест на каждый стоит в задаче, которой он
принадлежит.

1. Удалённый был вошедшим: следующий его запрос получает 403, как у отключённой учётки, а не продолжает сессию
   (задача 2); его сессии уничтожаются в момент удаления (задача 5).
2. Два удалённых проходили один тест: правило «первая / лучшая / последняя попытка» по-прежнему видит двух
   разных людей, число участников не меняется (задача 4).
3. Учётку с той же почтой заводят заново после удаления: создание проходит, уникальный `email_hash` освобождён
   (задача 4).
4. Преемник отключён, внешний, только участник или сам удаляемый: 400 и ничего не изменено (задача 5).
5. Подтверждение с пробелами по краям и в другом регистре почты принимается; чужая почта — 400 (задача 5).

---

## Задача 1. Эскизы с преамбулами

**Файлы:**

- Создать: `docs/wireframes/user-deletion.html` (каркас и стили — как у соседних эскизов `docs/wireframes/*.html`,
  ссылки — через `wf-links.js`).

Состояния, у каждого — преамбула: задача экрана, откуда пришёл суперадминистратор, что делает здесь, куда идёт
дальше.

1. Меню строки списка «Пользователи» у суперадмина: пункт «Удалить пользователя» последним, после разделителя, рядом
   с «Заблокировать». У администратора пункта нет.
2. Окно удаления, у удаляемого есть владение: четыре блока раздела 7 дизайна, «Кому передать» с вами по умолчанию,
   поле подтверждения, «Удалить навсегда» неактивна до совпадения.
3. Окно удаления, владения нет: блока «Будет передано» нет.
4. Окно, когда удалить нельзя: сам себя, суперадминистратор из настройки. Причина текстом,
   кнопки удаления нет.
5. Ошибка после нажатия: подтверждение не совпало или преемник стал недоступен.
6. Места истории после удаления: строка таблицы попыток в аналитике и автор комментария рецензирования с подписью
   «Удалённый пользователь»; список «Пользователи», где удалённого нет.

- [x] **Шаг 1.** Нарисовать шесть состояний с преамбулами.
- [x] **Шаг 2.** Открыть эскиз в браузере (Playwright), снять снимки, проверить соответствие разделу 7 дизайна.
- [x] **Шаг 3.** Показать владельцу. Дальше — только после «да» на эскизы; правки владельца вносятся до кода.

## Задача 2. Право, статус, отказ во входе

**Файлы:**

- Изменить: `shared/access/capabilities.ts` (после `users.role.assign` — `"users.delete"`),
  `shared/access/permissions.ts:23` (`SUPERADMIN_ONLY` += `"users.delete"`).
- Изменить: `shared/schema.ts:26` (перечисление `status` += `"deleted"`; колонка
  `deletedAt: timestamp("deleted_at")`).
- Создать: `shared/users/deleted-user.ts`.
- Изменить: `server/middleware/auth.ts:47,88`, `server/routes/auth.ts:52,162`, `server/routes/media.ts:227`,
  `server/services/participants-invite.ts:219` — `status === "inactive"` заменить на `isBlockedStatus(status)`.
- Создать: миграция `drizzle/0075_*.sql` через `npx drizzle-kit generate`; обновить снимок схемы pglite, как
  требует заметка о его отставании.
- Изменить: `docs/specs/access-control/role-model.md` — строка `users.delete` в каталоге (раздел 3), в матрице ролей
  (только суперпользователь) и в таблице маршрутов (`GET .../deletion-preview`, `DELETE /api/users/:id`).
- Тесты: `tests/access/permissions.test.ts`, `tests/deleted-user.test.ts`, тест мидлвара входа (дописать к
  существующему тесту `server/middleware/auth.ts`, найти по `grep -l "middleware/auth" tests`).

**Интерфейсы:**

- Производит: `DELETED_USER_LABEL = "Удалённый пользователь"`;
  `isDeletedUser(user: { status: string }): boolean`;
  `isBlockedStatus(status: string): boolean` — `true` для `inactive` и `deleted`.

- [x] **Шаг 1. Тесты.** `permissions.test.ts`: `hasPermission(["superadmin"], "users.delete") === true`,
  `hasPermission(["administrator"], "users.delete") === false`. `deleted-user.test.ts`: `isBlockedStatus` для
  `pending`, `active`, `inactive`, `deleted` — `false, false, true, true`. Тест мидлвара: сессия пользователя со
  статусом `deleted` — 403, как у `inactive` (так отвечают `requirePermission` и `requireUserContext`).
- [x] **Шаг 2.** Убедиться, что тесты падают: `npm test -- tests/access/permissions.test.ts tests/deleted-user.test.ts`.
- [x] **Шаг 3.** Реализовать, сгенерировать миграцию, проверить, что в ней только `ADD COLUMN "deleted_at"`.
- [x] **Шаг 4.** Тесты проходят; `npm run check` без ошибок.
- [ ] **Шаг 5.** Коммит по разрешению: `feat(users): право users.delete и статус deleted`.

## Задача 3. Виды ссылок на пользователя и тест полноты

**Файлы:**

- Создать: `server/services/user-deletion/references.ts`.
- Тест: `tests/user-deletion-references.test.ts`.

**Интерфейсы:**

- Производит:
  `type UserRefKind = "pii" | "ownership" | "access" | "history"`;
  `USER_REFERENCES: ReadonlyArray<{ table: string; column: string; kind: UserRefKind }>` — имена таблиц и колонок
  как в SQL. Содержимое — таблица раздела 5 дизайна плюс поля `users` из вида «Персональные данные». Колонки
  `users.organization`, `unit`, `position`, `created_by` — вид `history`.

- [x] **Шаг 1. Тест.** Обойти все экспорты `shared/schema.ts`, являющиеся таблицами (`is(value, PgTable)`), через
  `getTableConfig`. Колонка считается ссылкой на пользователя, если у неё внешний ключ на `users` или имя
  подходит под `/^(user_id|owner_id|grantee_id|reviewer_id|author_id|created_by|granted_by|assigned_by|imported_by|published_by|resolved_by|saved_by|autosave_by|lms_user_.+|lms_learner_id)$/`.
  Утверждения: каждая найденная колонка есть в `USER_REFERENCES`; каждая запись `USER_REFERENCES` существует в
  схеме; пары `(table, column)` не повторяются. Сообщение о падении называет колонку.
- [x] **Шаг 2.** Тест падает: `npm test -- tests/user-deletion-references.test.ts`.
- [x] **Шаг 3.** Заполнить `USER_REFERENCES`. Если тест найдёт колонку, которой нет в разделе 5 дизайна (например,
  `content_pages.created_by`), её вид — `history` для `*_by` и `ownership` для `owner_id`; каждая такая колонка
  перечисляется в отчёте владельцу.
- [x] **Шаг 4.** Тест проходит.
- [ ] **Шаг 5.** Коммит по разрешению: `feat(users): виды ссылок на пользователя и тест полноты`.

## Задача 4. Транзакция удаления в хранилище

**Файлы:**

- Создать: `server/storage/user-deletion-repository.ts`; подключить в `server/storage.ts` (контракт `IStorage` и
  фасад).
- Изменить: `server/storage/users-repository.ts:249` — `getUsers()` не отдаёт `status = 'deleted'`;
  `server/storage/groups-repository.ts:121` — `getGroupUsers()` тоже.
- Тест: `tests/it/user-deletion.it.test.ts` (`npm run test:it`).

**Интерфейсы:**

- Потребляет: `USER_REFERENCES` (задача 3), `DELETED_USER_LABEL` (задача 2).
- Производит:

```ts
type UserDeletionCounts = {
  ownership: { tests: number; topics: number; testFolders: number; media: number };
  access: { roles: number; grants: number; tokens: number; savedFilters: number };
  history: { attempts: number; scormAttempts: number; records: number };
};
getUserDeletionCounts(userId: string): Promise<UserDeletionCounts>;
deleteUserAnonymized(
  userId: string,
  opts: { successorId: string | null; now: Date },
): Promise<{ counts: UserDeletionCounts; removedRow: boolean }>;
```

Порядок в транзакции: передать владение (колонки вида `ownership`) преемнику; удалить строки вида `access`
(у `scenario_drafts` — обнулить автокопию, где `autosave_by` = удаляемый); стереть персональные данные `users` и
`scorm_attempts` удалённого, записав `DELETED_USER_LABEL` в `users.name` и `scorm_attempts.lms_user_name`;
поставить `status = 'deleted'`, `deleted_at = now`. `scorm_attempts.lms_user_id` удалённого получает безличную
метку `deleted:<id>`, а не `NULL`: по нему сводка пакета считает уникальных участников (решение владельца
2026-12-23). Поля собственных строк пользователя помечены в `USER_REFERENCES` полем `of` (колонка, по которой
выбираются строки) и ссылкой, держащей строку, не считаются. Если после этого ни одна колонка вида `history` на него не
ссылается — удалить строку целиком и вернуть `removedRow: true`.

- [x] **Шаг 1. Тесты.** На pglite:
  - удаление автора с тестом, темой, папкой и изображением: владелец всех четырёх — преемник, `counts.ownership`
    равен `{1, 1, 1, 1}`;
  - у удалённого нет ролей, грантов, токенов, сохранённых фильтров и срезов; членство в группе и назначение
    остались;
  - в строке `users`: `email`, `email_hash`, `password_hash`, `external_key`, `lms_learner_id`, `expires_at` —
    `NULL`, `name` — «Удалённый пользователь», `organization` не изменилась, `status = 'deleted'`;
  - два удалённых участника с попытками одного теста: в `attempts` по-прежнему два разных `user_id`
    (главное для проверки, п. 2);
  - после удаления создаётся новая учётка с той же почтой (п. 3);
  - учётка без единой ссылки: строки нет, `removedRow: true`;
  - `getUsers()` и `getGroupUsers()` удалённого не отдают, `getUser(id)` отдаёт (история читает имя по нему).
- [x] **Шаг 2.** Тесты падают: `npm run test:it -- tests/it/user-deletion.it.test.ts`.
- [x] **Шаг 3.** Реализовать репозиторий, обойдя `USER_REFERENCES` по видам, а не перечисляя таблицы второй раз.
- [x] **Шаг 4.** Тесты проходят; соседние тесты пользователей и групп:
  `npm test -- tests/routes.users.coverage.test.ts tests/routes.questions-users-assignments.test.ts`.
- [ ] **Шаг 5.** Коммит по разрешению: `feat(users): транзакция удаления с обезличиванием`.

## Задача 5. Сервис, маршруты и журнал

**Файлы:**

- Создать: `server/services/user-deletion/index.ts`.
- Изменить: `server/routes/users.ts` — два маршрута до `/:id`-маршрутов правки; `GET /:id` (строка 176) отвечает
  404 удалённому; `server/logger.ts:309` — `userDelete`.
- Тест: `tests/routes.users-delete.test.ts` (обвязка — как в `tests/routes.users-external.test.ts`: поднятый мок
  хранилища).

**Интерфейсы:**

- Потребляет: `getUserDeletionCounts`, `deleteUserAnonymized` (задача 4); `isSuperadmin`, `getEffectiveRoles` из
  `server/services/access.ts`; `mayHoldContentAccess` из `shared/access/roles.ts`.
- Производит:

```ts
type DeletionBlocker = "self" | "configSuperadmin";
type PersonRef = { id: string; name: string | null; email: string | null };
buildDeletionPreview(actorId: string, targetId: string): Promise<{
  user: PersonRef;
  counts: UserDeletionCounts;
  blocker: DeletionBlocker | null;
  successors: PersonRef[];
  defaultSuccessorId: string | null;
}>;
performUserDeletion(
  actorId: string,
  targetId: string,
  body: { successorId?: string | null; confirm?: string },
  now?: Date,
): Promise<{ counts: UserDeletionCounts; successorId: string | null }>;
destroyUserSessions(store: Store, userId: string): Promise<number>;
```

  Ошибки — `UserDeletionError` с кодом: `not_found` -> 404, `blocked` -> 409, `confirm_mismatch` и
  `bad_successor` -> 400.

Маршруты: `GET /api/users/:id/deletion-preview` и `DELETE /api/users/:id`, оба — `requirePermission("users.delete")`.
Преемник нужен, только когда сумма `counts.ownership` больше нуля. Подходящий преемник: не удаляемый, статус
`active`, не внешний, `mayHoldContentAccess` по действующим ролям. Преемник по умолчанию — тот, кто удаляет.
Подтверждение: `confirm.trim()` против почты без учёта регистра, у учётки без почты — против имени с точным
регистром.

Сессии удалённого уничтожаются сразу после транзакции: обход хранилища сессий (`MemoryStore.all` и `destroy`) по
`session.userId`. Без этого маршруты под простым `requireAuth` (он проверяет только наличие сессии, не статус:
`change-password`, `complete-first-login`, `logs/client`, медиа, отчёт) продолжали бы обслуживать удалённого до
истечения cookie. Найдено при выполнении задачи 2.

- [x] **Шаг 1. Тесты.**
  - администратор — 403 на оба адреса; суперадмин — 200;
  - удалить себя и суперадмина из настройки — 409 с `blocker` в теле, хранилище не вызвано;
  - преемник отключён, внешний, только `learner`, сам удаляемый — 400 `bad_successor` (п. 4);
  - `confirm = "  USER@Example.com "` при почте `user@example.com` — 200; чужая почта — 400 (п. 5);
  - удаляемый без владения и без `successorId` — 200;
  - `GET /api/users/:id` удалённого — 404;
  - после 200 вызван `audit.userDelete` с идентификаторами и числами, без имени и почты;
  - после 200 сессия удалённого уничтожена: его следующий запрос под `requireAuth` — 401.
- [x] **Шаг 2.** Тесты падают: `npm test -- tests/routes.users-delete.test.ts`.
- [x] **Шаг 3.** Реализовать.
- [x] **Шаг 4.** Тесты проходят; `npm run check`.
**Отклонения, найденные при выполнении (2026-12-23).**

- Причины отказа — две: `self` и `configSuperadmin`. Хранимой роли «Суперпользователь» в продукте нет:
  суперадминистратор берётся только из `SUPERADMIN_EMAILS` (`shared/access/roles.ts`, `isStoredRole` её
  исключает), поэтому третья причина дизайна совпадает со второй. Владелец согласился: дизайн и эскиз исправлены.
- `rejectDeletedTarget` стоит не только на `GET /:id`, а на всех маршрутах `/:id` после проверки права: иначе
  `activate`, `PUT /:id` или `reset-password` вернули бы обезличенную строку к жизни.
- `performUserDeletion` возвращает и фактического преемника: он нужен журналу, когда `successorId` не передан и
  преемником стал удаляющий.

- [ ] **Шаг 5.** Коммит по разрешению: `feat(users): предпросмотр и удаление пользователя через API`.

## Задача 6. Окно удаления в «Пользователях»

**Файлы:**

- Создать: `client/src/features/users/delete-user-dialog.tsx`.
- Изменить: `client/src/pages/author/users.tsx` — пункт меню строки (около строки 798) и кнопка в ящике правки
  пользователя, оба — только при `can("users.delete")`.
- Тест: `client/src/features/users/__tests__/delete-user-dialog.test.tsx`.

**Интерфейсы:**

- Потребляет: ответы `GET .../deletion-preview` и `DELETE /api/users/:id` (задача 5).
- Производит: компонент `DeleteUserDialog` со свойствами
  `{ userId: string | null; open: boolean; onClose(): void; onDeleted(): void }`.

Вёрстка — по согласованному эскизу задачи 1, компоненты — `ModalDialog`, `Select`, `TextField` и прочие из
`@skillum/ui-kit`, значок пункта меню — `UserMinus` или выбранный в эскизе. После удаления — сброс запросов
`/api/users` и закрытие ящика.

- [x] **Шаг 1. Тесты.** «Удалить навсегда» неактивна, пока подтверждение не совпало; блок «Будет передано» есть
  только при владении; при `blocker` вместо кнопки — причина; без права `users.delete` пункта меню нет.
- [x] **Шаг 2.** Тесты падают: `npm test -- client/src/features/users/__tests__/delete-user-dialog.test.tsx`.
- [x] **Шаг 3.** Реализовать.
- [x] **Шаг 4.** Тесты проходят, плюс `npm test -- client/src/pages/author/__tests__/users.test.tsx`.
**Отклонения, найденные при выполнении (2026-12-23).**

- Свойства окна — `{ user, actorId, open, onClose, onDeleted }`: имя ролей для строки «Роль «Автор»» берётся из
  строки списка, а пометка «(вы)» у преемника — из `actorId`.
- Право проверяется `hasPermission(actorRoles, "users.delete")` по действующим ролям сессии — тот же результат, что
  `can`, но без зависимости от заглушки `useAuth` в тестах страницы. Значок — `Trash2`, как в эскизе.
- Счётчики предпросмотра разбиты мельче, чем в задаче 4, чтобы окно печатало строки эскиза: гранты — на тесты и
  папки (`contentGrants`) и на темы (`topicGrants`), токены — на личные ссылки (`links`) и сброс пароля
  (`resetTokens`, в окне не показываются), история — с отдельными `groups` и `assignments`.
- Сервер не говорит, ЧЕМ преемник стал негоден, поэтому у поля «Кому передать» — общий текст «Не может принять
  владение», а не «Учётка заблокирована» из эскиза; баннер называет преемника по имени.

- [ ] **Шаг 5.** Коммит по разрешению: `feat(users): окно удаления пользователя`.

## Задача 7. Приёмка в браузере и документация

**Файлы:**

- Изменить: `docs/guides/` — раздел о пользователях в руководстве, где описано «Заблокировать» (найти по
  `grep -ln "Заблокировать" docs/guides`); `docs/reports/ANALYSIS_*.md` — новая строка «Удаление пользователя с
  обезличиванием» на нашей стороне, если таблица возможностей там есть; `CLAUDE.md` — абзац о статусе `deleted` и
  `deleted_at` в разделе «Database».

- [ ] **Шаг 1.** Локально (`npm run dev`, общая dev-БД) завести автора с тестом, темой и изображением и участника с
  попыткой. Под суперадмином в Playwright: окно по эскизу, удаление автора с передачей себе, удаление участника.
- [ ] **Шаг 2.** Проверить: в «Пользователях» удалённых нет ни при каком фильтре; в выборе владельца, гранта,
  назначения, рецензента и в составе группы — нет; карточка по адресу — «Пользователь не найден»; в аналитике
  теста попытка участника подписана «Удалённый пользователь», число участников прежнее; администратор пункта меню
  не видит. Снимки — сверка с эскизом.
- [ ] **Шаг 3.** Удалить свои тестовые данные из общей dev-БД.
- [ ] **Шаг 4.** Обновить документы, `markdownlint-cli2` по каждому изменённому md.
- [ ] **Шаг 5.** Коммит по разрешению: `docs(users): удаление пользователя в руководстве и модели ролей`.

После задачи 7 — отчёт владельцу и вопрос о полном прогоне. Слияние, выпуск и удаление служебной учётки
`sim-convert@local.test` на проде — отдельными разрешениями.
