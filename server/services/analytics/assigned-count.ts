/**
 * @module server/services/analytics/assigned-count
 * @description PRD-56 FR-06: сколько людей среза получили назначение теста.
 *
 * Величина отвечает на «сколько позвали» и стоит рядом с «сколько начали»: без неё срез
 * рассказывает только про пришедших и молчит про тех, кого позвали, а они не явились.
 *
 * Считается НЕ у всякого среза, и это принципиально. Назначение существует до прохождения и
 * относится к ЧЕЛОВЕКУ, а срез бывает построен по свойству ПОПЫТКИ — номеру, варианту выдачи,
 * версии публикации, источнику. «Сколько назначено второй попытке» не значит ничего: назначают
 * не попытку. Там, где величина неприменима, читатель отвечает `null`, а экран рисует прочерк
 * (FR-27): выдумать для неё число значило бы показать величину, которую нельзя истолковать
 * (FR-29).
 */

import { orgValueKey, type OrgField } from "@shared/org-fields";

import { logger } from "../../logger";
import { storage } from "../../storage";

/** Готовый справочник назначений теста: счёт по срезам без новых запросов. */
export interface AssignedReader {
  /**
   * Сколько участников среза получили назначение.
   *
   * @param groupIds группы, которыми описан срез: пустой список — срез без условий («тест
   *   целиком»), и тогда считаются все назначенные. `null` — срез описан не группами, и
   *   величина к нему неприменима.
   */
  countFor(groupIds: readonly string[] | null): number | null;

  /**
   * Сколько назначенных — внешние участники, а сколько сотрудники.
   *
   * Отдельный счёт, потому что «внутренние и внешние» — ось про ЛЮДЕЙ, как и группа: у
   * назначенного, который так и не начал, источника и номера попытки не существует, а
   * признак внешнего есть всегда (PRD-28).
   *
   * @param external считать внешних (`true`) либо сотрудников (`false`)
   */
  countByKind(external: boolean): number;

  /**
   * Сколько назначенных несут в профиле это значение оргполя (план оргструктуры, Р-7).
   *
   * Оргструктура — свойство ЧЕЛОВЕКА, как группа, поэтому у назначенного, который не начинал,
   * ответ есть: его отдел известен из профиля. Значение сравнивается по правилу
   * `shared/org-fields` — разные написания одного отдела считаются вместе.
   *
   * @param field оргполе оси
   * @param value значение среза; `null` — срез «не указано», назначенные с пустым полем
   * @returns число назначенных; `null`, когда назначения прочитать не удалось
   */
  countByOrg(field: OrgField, value: string | null): number | null;
}

/** One person the test is assigned to, whichever way: personally, through a group or both. */
export interface AssignedPerson {
  userId: string;
  /** Display name; the account may have none before the first login. */
  name: string;
  external: boolean;
  /** Org fields of the PROFILE: a person who has not started has no passage to take them from. */
  org: Partial<Record<OrgField, string | null>>;
  /** The LAST assignment of the person and its due date. */
  assignedAt: Date | null;
  dueDate: Date | null;
}

/** Everybody the test is assigned to, and the groups that were read on the way. */
export interface AssignedPeople {
  people: ReadonlyMap<string, AssignedPerson>;
  /** Groups the test is assigned to, including those without members. */
  assignedGroupIds: readonly string[];
  /** Member ids of every group read: the assigned ones and the requested extra ones. */
  membersOfGroup: ReadonlyMap<string, readonly string[]>;
}

/**
 * Read who the test is assigned to — the ONE list behind «Назначено» of the slices and of the
 * table «Контроль прохождения по группам» (PRD-56 FR-06, FR-09): two readings would drift apart.
 *
 * An assignment of a group is an assignment of each of its members, so a person called both
 * personally and through a group is one person.
 *
 * @param testId the test
 * @param extraGroupIds groups whose members are needed although the test is not assigned to them
 * @returns people by id and the members of the groups read
 * @throws when the assignments cannot be read; the caller decides whether it can do without them
 */
export async function readAssignedPeople(
  testId: string,
  extraGroupIds: readonly string[] = [],
): Promise<AssignedPeople> {
  const assignments = await storage.getTestAssignments(testId);
  const assignedGroupIds = [...new Set(assignments.flatMap(a => (a.groupId ? [a.groupId] : [])))];

  /** Accounts already read with the members of a group: the rest are few and read one by one. */
  const accounts = new Map<string, Awaited<ReturnType<typeof storage.getGroupUsers>>[number]>();
  const membersOfGroup = new Map<string, string[]>(
    await Promise.all([...new Set([...extraGroupIds, ...assignedGroupIds])].map(async id => {
      const members = await storage.getGroupUsers(id);
      for (const member of members) accounts.set(member.id, member);
      return [id, members.map(member => member.id)] as const;
    })),
  );

  /** The last assignment of every assigned person. */
  const last = new Map<string, (typeof assignments)[number]>();
  for (const assignment of assignments) {
    const called = [
      ...(assignment.userId ? [assignment.userId] : []),
      ...(assignment.groupId ? membersOfGroup.get(assignment.groupId) ?? [] : []),
    ];
    for (const userId of called) {
      const known = last.get(userId);
      if (!known || (assignment.assignedAt?.getTime() ?? 0) > (known.assignedAt?.getTime() ?? 0)) {
        last.set(userId, assignment);
      }
    }
  }

  await Promise.all([...last.keys()].filter(id => !accounts.has(id)).map(async id => {
    const user = await storage.getUser(id);
    if (user) accounts.set(id, user);
  }));

  return {
    people: new Map([...last].map(([userId, assignment]) => {
      const account = accounts.get(userId);
      return [userId, {
        userId,
        name: account?.name || account?.email || "Участник",
        external: account?.isExternal === true,
        org: {
          organization: account?.organization, unit: account?.unit, position: account?.position,
        },
        assignedAt: assignment.assignedAt ?? null,
        dueDate: assignment.dueDate ?? null,
      }];
    })),
    assignedGroupIds,
    membersOfGroup,
  };
}

/**
 * Прочитать назначения теста и членство всех групп, которые в них участвуют.
 *
 * Членство групп СРЕЗОВ дочитывается тоже: срез может ссылаться на группу, которой тест не
 * назначали вовсе, и её участники должны дать честный ноль, а не остаться непосчитанными.
 *
 * @param testId тест — рамка расчёта
 * @param sliceGroupIds группы, встречающиеся в срезах этого запроса
 */
export async function readAssigned(
  testId: string,
  sliceGroupIds: readonly string[] = [],
): Promise<AssignedReader> {
  /**
   * Назначения — ДОПОЛНЕНИЕ к срезу, а не условие его существования: прохождения случились
   * независимо от того, прочиталось ли, кого звали. Сбой чтения уходит в лог, а величина
   * отвечает «неизвестно» прочерком — экран срезов от этого не перестаёт работать.
   */
  let assigned: AssignedPeople;
  try {
    assigned = await readAssignedPeople(testId, sliceGroupIds);
  } catch (error) {
    logger.warn("Назначения теста не прочитаны — " + (error as Error).message);
    return { countFor: () => null, countByKind: () => 0, countByOrg: () => null };
  }
  const { people, membersOfGroup } = assigned;

  return {
    countByOrg(field, value) {
      const wanted = orgValueKey(value);
      return [...people.values()].filter(person => orgValueKey(person.org[field]) === wanted).length;
    },

    countByKind(wantExternal) {
      return [...people.values()].filter(person => person.external === wantExternal).length;
    },

    countFor(groupIds) {
      if (groupIds === null) return null;
      if (groupIds.length === 0) return people.size;
      const inSlice = new Set(groupIds.flatMap(groupId => membersOfGroup.get(groupId) ?? []));
      return [...inSlice].filter(userId => people.has(userId)).length;
    },
  };
}
