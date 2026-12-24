/**
 * @module pages/author/__tests__/users.delete.test
 * @description Where deleting a user is offered on the user-management page (design
 * docs/specs/2026-12-23-user-deletion-design.md, section 7; wireframe
 * docs/wireframes/user-deletion.html, states menu, menu-blocked, edit): the last row-menu item
 * and a button in the edit drawer, superadmin only; on the own row the item stays, dead, with
 * the reason. `fetch` is stubbed per URL; the session roles are switched per test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";

const session = vi.hoisted(() => ({ user: { id: "su", name: "Смирнов Алексей", roles: ["superadmin"] as string[] } }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: session.user }) }));

import UsersPage from "../users";
import { ToastProvider } from "@skillum/ui-kit";

const row = (id: string, email: string, name: string, roles: string[]) => ({
  id, email, name, roles, status: "active", isExternal: false, mustChangePassword: false, gdprConsent: true,
  lastLoginAt: null, expiresAt: null, createdAt: "2026-02-03T11:02:00Z",
});
const self = row("su", "a.smirnov@x.ru", "Смирнов Алексей", ["administrator"]);
const petrov = row("t1", "i.petrov@x.ru", "Петров Иван", ["author"]);

function json(body: unknown) {
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
}

beforeEach(() => {
  session.user = { id: "su", name: "Смирнов Алексей", roles: ["superadmin"] };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    if (u === "/api/users") return json([self, petrov]);
    if (u.endsWith("/deletion-preview")) {
      return json({
        user: { id: "t1", name: "Петров Иван", email: "i.petrov@x.ru" },
        counts: {
          ownership: { tests: 0, topics: 0, testFolders: 0, media: 0 },
          access: { roles: 1, contentGrants: 0, topicGrants: 0, links: 0, resetTokens: 0, savedFilters: 0 },
          history: { attempts: 0, scormAttempts: 0, groups: 0, assignments: 0, records: 0 },
        },
        blocker: null, successors: [], defaultSuccessorId: null,
      });
    }
    return json([]);
  }));
});
afterEach(() => vi.unstubAllGlobals());

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: getQueryFn({ on401: "throw" }) } } });
  render(<QueryClientProvider client={client}><ToastProvider><UsersPage /></ToastProvider></QueryClientProvider>);
}

async function openRowMenu(email: string) {
  const tr = (await screen.findByText(email)).closest("tr")!;
  fireEvent.click(within(tr).getByLabelText("Действия"));
  await screen.findByRole("menuitem", { name: "Редактировать" });
}

describe("удаление пользователя на странице «Пользователи»", () => {
  it("у суперадмина — последний пункт меню, он открывает окно удаления", async () => {
    renderPage();
    await openRowMenu("i.petrov@x.ru");
    const item = screen.getByRole("menuitem", { name: /Удалить пользователя/ });
    expect((item as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(item);
    expect(await screen.findByText("Удалить пользователя навсегда?")).toBeTruthy();
  });

  it("на своей строке пункт неактивен и называет причину", async () => {
    renderPage();
    await openRowMenu("a.smirnov@x.ru");
    const item = screen.getByRole("menuitem", { name: /Удалить пользователя/ });
    expect((item as HTMLButtonElement).disabled).toBe(true);
    expect(within(item).getByText("Себя удалить нельзя")).toBeTruthy();
  });

  it("у администратора пункта нет", async () => {
    session.user = { id: "admin", name: "Админ", roles: ["administrator"] };
    renderPage();
    await openRowMenu("i.petrov@x.ru");
    expect(screen.queryByRole("menuitem", { name: /Удалить пользователя/ })).toBeNull();
  });

  it("в окне правки — кнопка слева, она закрывает правку и открывает окно удаления", async () => {
    renderPage();
    await openRowMenu("i.petrov@x.ru");
    fireEvent.click(screen.getByRole("menuitem", { name: "Редактировать" }));
    fireEvent.click(await screen.findByRole("button", { name: "Удалить пользователя" }));
    expect(await screen.findByText("Удалить пользователя навсегда?")).toBeTruthy();
  });
});
