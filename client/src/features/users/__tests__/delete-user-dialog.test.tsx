/**
 * @module features/users/__tests__/delete-user-dialog.test
 * @description The user deletion dialog (design docs/specs/2026-12-23-user-deletion-design.md,
 * section 7; wireframe docs/wireframes/user-deletion.html, states dlg-owner, dlg-plain,
 * dlg-error): the blocks follow the preview counts, «Удалить навсегда» waits for the typed
 * confirmation, a blocker replaces the button with its reason, and a server refusal keeps what
 * was typed. `fetch` is stubbed per URL.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@skillum/ui-kit";
import { DeleteUserDialog } from "../delete-user-dialog";

const zero = {
  ownership: { tests: 0, topics: 0, testFolders: 0, media: 0 },
  access: { roles: 1, contentGrants: 0, topicGrants: 0, links: 1, resetTokens: 0, savedFilters: 0 },
  history: { attempts: 6, scormAttempts: 0, groups: 1, assignments: 2, records: 0 },
};
const owning = {
  ownership: { tests: 4, topics: 2, testFolders: 1, media: 28 },
  access: { roles: 1, contentGrants: 3, topicGrants: 1, links: 2, resetTokens: 1, savedFilters: 5 },
  history: { attempts: 30, scormAttempts: 7, groups: 2, assignments: 3, records: 112 },
};
const petrov = { id: "t1", name: "Петров Иван", email: "i.petrov@severstal-service.ru", roles: ["author"] };
const successors = [
  { id: "a2", name: "Ковалёва Мария", email: "m.kovaleva@x.ru" },
  { id: "su", name: "Смирнов Алексей", email: "a.smirnov@x.ru" },
];

function json(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
}

let preview: Record<string, unknown>;
let deleteAnswer: Response;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  preview = { user: petrov, counts: zero, blocker: null, successors: [], defaultSuccessorId: null };
  deleteAnswer = json({ success: true, counts: zero });
  fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    if ((options?.method ?? "GET").toUpperCase() === "DELETE") return deleteAnswer;
    if (String(url).endsWith("/deletion-preview")) return json(preview);
    return json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function renderDialog(onDeleted = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}><ToastProvider>
      <DeleteUserDialog user={petrov} actorId="su" open onClose={vi.fn()} onDeleted={onDeleted} />
    </ToastProvider></QueryClientProvider>,
  );
  return onDeleted;
}

const confirmButton = () => screen.getByRole("button", { name: "Удалить навсегда" });
const typeConfirm = (value: string) =>
  fireEvent.change(screen.getByLabelText("Введите почту пользователя для подтверждения:"), { target: { value } });

describe("<DeleteUserDialog />", () => {
  it("без владения: блока «Будет передано» нет, строки снятого и оставшегося — по числам", async () => {
    renderDialog();
    expect(await screen.findByText("Будет снято")).toBeTruthy();
    expect(screen.queryByText("Будет передано")).toBeNull();
    expect(screen.getByText("Роль «Автор»")).toBeTruthy();
    expect(screen.getByText("1 личная ссылка на прохождение")).toBeTruthy();
    expect(screen.getByText("6 прохождений — в статистике под именем «Удалённый пользователь»")).toBeTruthy();
    expect(screen.getByText("Членство в 1 группе и 2 назначения")).toBeTruthy();
  });

  it("с владением: что передаётся и кому, по умолчанию — вы", async () => {
    preview = { ...preview, counts: owning, successors, defaultSuccessorId: "su" };
    renderDialog();
    expect(await screen.findByText("Будет передано")).toBeTruthy();
    expect(screen.getByText("4 теста, 2 темы, 1 папка тестов, 28 изображений")).toBeTruthy();
    expect(screen.getByText("Смирнов Алексей (вы)")).toBeTruthy();
    expect(screen.getByText("3 доступа к чужим тестам и папкам, 1 доступ к теме")).toBeTruthy();
    expect(screen.getByText("5 сохранённых срезов и фильтров")).toBeTruthy();
    expect(screen.getByText("112 записей истории: создал, опубликовал, прокомментировал")).toBeTruthy();
  });

  it("«Удалить навсегда» неактивна, пока почта не совпала; регистр и пробелы не важны", async () => {
    renderDialog();
    await screen.findByText("Будет снято");
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(true);
    typeConfirm("i.petrov@severstal");
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(true);
    typeConfirm("  I.Petrov@Severstal-Service.ru ");
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("удаление уходит с преемником и подтверждением, затем onDeleted", async () => {
    preview = { ...preview, counts: owning, successors, defaultSuccessorId: "su" };
    const onDeleted = renderDialog();
    await screen.findByText("Будет передано");
    typeConfirm("i.petrov@severstal-service.ru");
    fireEvent.click(confirmButton());
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    const call = fetchMock.mock.calls.find(([, o]) => (o as RequestInit | undefined)?.method === "DELETE")!;
    expect(call[0]).toBe("/api/users/t1");
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({
      successorId: "su", confirm: "i.petrov@severstal-service.ru",
    });
  });

  it("причина запрета вместо кнопки удаления", async () => {
    preview = { ...preview, blocker: "configSuperadmin" };
    renderDialog();
    expect(await screen.findByText("Учётка из настроек сервера")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Удалить навсегда" })).toBeNull();
    expect(screen.queryByText("Будет снято")).toBeNull();
  });

  it("отказ по преемнику: баннер, ошибка у поля, введённое не стёрто", async () => {
    preview = { ...preview, counts: owning, successors, defaultSuccessorId: "su" };
    deleteAnswer = json({ error: "refused", code: "bad_successor", blocker: null }, 400);
    renderDialog();
    await screen.findByText("Будет передано");
    typeConfirm("i.petrov@severstal-service.ru");
    fireEvent.click(confirmButton());
    expect(await screen.findByText("Пользователь не удалён")).toBeTruthy();
    expect(screen.getByText("Не может принять владение")).toBeTruthy();
    expect((screen.getByLabelText("Введите почту пользователя для подтверждения:") as HTMLInputElement).value)
      .toBe("i.petrov@severstal-service.ru");
  });

  it("у учётки без почты подтверждают именем, с учётом регистра", async () => {
    preview = { ...preview, user: { id: "t1", name: "Участник 7F3A", email: null } };
    renderDialog();
    const field = await screen.findByLabelText("Введите имя пользователя для подтверждения:");
    fireEvent.change(field, { target: { value: "участник 7f3a" } });
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: "Участник 7F3A" } });
    expect((confirmButton() as HTMLButtonElement).disabled).toBe(false);
  });
});
