/**
 * @module features/tests/list/__tests__/public-link-modal.test
 * @description Component tests for the public link window: the disabled state with the
 * enable action, the enabled state with copy / rotate / disable, and the unpublished test
 * that cannot be given a link. Stage 2: the group is optional — picked, created by name or left
 * out — and is sent with the request; the link's group is shown, «Выпустить новую» asks for the
 * group first, and a link that does not record is flagged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { toastMock } = vi.hoisted(() => ({ toastMock: vi.fn() }));
vi.mock("@skillum/ui-kit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@skillum/ui-kit")>()),
  useToast: () => ({ push: toastMock, dismiss: vi.fn(), clear: vi.fn() }),
}));

import { PublicLinkModal } from "../public-link-modal";

const URL_1 = "http://localhost/p/" + "a".repeat(64);
const URL_2 = "http://localhost/p/" + "b".repeat(64);

const GROUPS = [{ id: "g1", name: "Демо 23.12" }, { id: "g2", name: "Партнёры" }];

let state: {
  url: string | null;
  published: boolean;
  recording?: boolean;
  group?: { id: string; name: string } | null;
  groups?: { id: string; name: string }[];
};
let calls: { url: string; method: string; body?: unknown }[];

beforeEach(() => {
  toastMock.mockClear();
  calls = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method || "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url: String(url), method, ...(body ? { body } : {}) });
    if (method === "POST") {
      const group = body?.groupName
        ? { id: "g-new", name: body.groupName }
        : GROUPS.find((g) => g.id === body?.groupId) ?? null;
      state = { url: URL_2, published: true, recording: true, group, groups: GROUPS };
    }
    if (method === "DELETE") state = { url: null, published: true, group: null, groups: GROUPS };
    const answer = state;
    return { ok: true, status: 200, json: async () => answer, text: async () => JSON.stringify(answer) };
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

/** Open the group list of the window. */
function openGroups() {
  const trigger = document.querySelector('[data-testid="public-link-group"] [aria-haspopup="listbox"]');
  if (!trigger) throw new Error("group select trigger not found");
  fireEvent.click(trigger);
}

/** Open the group list of the window and pick a group by its name. */
function pickGroup(name: string) {
  openGroups();
  fireEvent.click(screen.getByRole("option", { name }));
}

function renderModal() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PublicLinkModal test={{ id: "t1", title: "Тест" }} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe("PublicLinkModal", () => {
  it("enables a link without a group", async () => {
    state = { url: null, published: true, group: null, groups: GROUPS };
    renderModal();
    const enable = (await screen.findByTestId("public-link-enable")) as HTMLButtonElement;
    await waitFor(() => expect(enable.disabled).toBe(false));
    fireEvent.click(enable);
    await waitFor(() => expect(screen.getByTestId("public-link-group-name").textContent).toBe("Без группы"));
    expect(calls).toContainEqual({ url: "/api/tests/t1/public-link", method: "POST", body: {} });
  });

  it("creates a new group by typing its name", async () => {
    state = { url: null, published: true, group: null, groups: GROUPS };
    renderModal();
    await screen.findByText("Без группы");
    openGroups();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Выставка" } });
    fireEvent.click(screen.getByRole("option", { name: "Создать группу «Выставка»" }));
    fireEvent.click(screen.getByTestId("public-link-enable"));
    await waitFor(() => expect(screen.getByTestId("public-link-group-name").textContent).toBe("Выставка"));
    expect(calls).toContainEqual({ url: "/api/tests/t1/public-link", method: "POST", body: { groupName: "Выставка" } });
  });

  it("sends the picked group with POST", async () => {
    state = { url: null, published: true, group: null, groups: GROUPS };
    renderModal();
    expect(await screen.findByText("Ссылка выключена")).toBeTruthy();
    const enable = (await screen.findByTestId("public-link-enable")) as HTMLButtonElement;
    await screen.findByText("Без группы");

    pickGroup("Демо 23.12");
    await waitFor(() => expect(enable.disabled).toBe(false));
    fireEvent.click(enable);
    await waitFor(() => expect((screen.getByTestId("public-link-url") as HTMLInputElement).value).toBe(URL_2));
    expect(calls).toContainEqual({ url: "/api/tests/t1/public-link", method: "POST", body: { groupId: "g1" } });
    expect(screen.getByTestId("public-link-group-name").textContent).toBe("Демо 23.12");
  });

  it("asks for the group before reissuing and keeps the link on cancel", async () => {
    state = { url: URL_1, published: true, group: GROUPS[0], groups: GROUPS };
    renderModal();
    await screen.findByTestId("public-link-url");
    fireEvent.click(screen.getByTestId("public-link-rotate"));
    expect(await screen.findByText("Новая ссылка")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);

    fireEvent.click(screen.getByText("Отмена"));
    expect((await screen.findByTestId("public-link-url") as HTMLInputElement).value).toBe(URL_1);

    fireEvent.click(screen.getByTestId("public-link-rotate"));
    pickGroup("Партнёры");
    fireEvent.click(screen.getByTestId("public-link-reissue"));
    await waitFor(() => expect((screen.getByTestId("public-link-url") as HTMLInputElement).value).toBe(URL_2));
    expect(calls).toContainEqual({ url: "/api/tests/t1/public-link", method: "POST", body: { groupId: "g2" } });
    expect(screen.getByTestId("public-link-group-name").textContent).toBe("Партнёры");
  });

  it("flags a link that does not record", async () => {
    state = { url: URL_1, published: true, recording: false, group: null, groups: GROUPS };
    renderModal();
    expect(await screen.findByText("Прохождения не сохраняются")).toBeTruthy();
  });

  it("shows the link and copies, rotates and disables it", async () => {
    state = { url: URL_1, published: true, group: GROUPS[0], groups: GROUPS };
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderModal();
    const input = (await screen.findByTestId("public-link-url")) as HTMLInputElement;
    expect(input.value).toBe(URL_1);

    fireEvent.click(screen.getByTestId("public-link-copy"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(URL_1));
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ title: "Ссылка скопирована" })));

    fireEvent.click(screen.getByTestId("public-link-rotate"));
    fireEvent.click(await screen.findByTestId("public-link-reissue"));
    await waitFor(() => expect((screen.getByTestId("public-link-url") as HTMLInputElement).value).toBe(URL_2));
    expect(calls).toContainEqual({ url: "/api/tests/t1/public-link", method: "POST", body: { groupId: "g1" } });

    fireEvent.click(screen.getByTestId("public-link-disable"));
    await waitFor(() => expect(calls).toContainEqual({ url: "/api/tests/t1/public-link", method: "DELETE" }));
    expect(await screen.findByText("Ссылка выключена")).toBeTruthy();
  });

  it("blocks enabling for an unpublished test and explains why", async () => {
    state = { url: null, published: false };
    renderModal();
    expect(await screen.findByText("Ссылку можно выпустить только для опубликованного теста.")).toBeTruthy();
    expect((screen.getByTestId("public-link-enable") as HTMLButtonElement).disabled).toBe(true);
  });
});
