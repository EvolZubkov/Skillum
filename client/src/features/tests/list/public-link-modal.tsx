/**
 * @module features/tests/list/public-link-modal
 * @description Public link window of a published test: shows the link, copies it, issues a new
 * one (the old one stops working) or disables it. Anyone holding the link takes the test without
 * signing in. Stage 2 (wireframe `docs/wireframes/public-link-group.html`): the link is issued
 * with a required GROUP its passages are attributed to in analytics; the group is shown read-only
 * and changing it means issuing a new link. A link issued before stage 2 has no group and records
 * nothing — the window says so. The server gates every call by `tests.edit` plus the edit scope
 * of the test.
 */
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banner, Button, FormField, Input, ModalDialog, Select, Stack, Text, useToast } from "@skillum/ui-kit";
import { Copy, RefreshCw, Link2Off, Link2 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

/** A group the passages of a link can be attributed to. */
interface GroupOption {
  id: string;
  name: string;
}

/** Server answer of `/api/tests/:id/public-link`. */
interface PublicLinkState {
  url: string | null;
  published: boolean;
  /** The link's group; `null` without a link, for a stage 1 link or a deleted group. */
  group?: GroupOption | null;
  /** Groups to pick from. */
  groups?: GroupOption[];
}

/** What a mutation does: issue (or reissue) with a group, or disable. */
type LinkAction = { method: "POST"; groupId: string } | { method: "DELETE" };

/**
 * Window with the public link of a test.
 * @param props.test The test to manage, or `null` while the window is closed.
 * @param props.onClose Called when the window is dismissed.
 */
export function PublicLinkModal({
  test,
  onClose,
}: {
  test: { id: string; title: string } | null;
  onClose: () => void;
}) {
  const { push: toast } = useToast();
  const queryClient = useQueryClient();
  const testId = test?.id ?? null;
  const queryKey = ["/api/tests", testId, "public-link"];
  /** The group picked for enabling or reissuing; empty = not picked yet. */
  const [picked, setPicked] = useState("");
  /** The «Выпустить новую» step: the group is asked before the link is replaced. */
  const [reissuing, setReissuing] = useState(false);

  const { data } = useQuery<PublicLinkState>({
    queryKey,
    queryFn: async () => {
      const res = await fetch(`/api/tests/${testId}/public-link`, { credentials: "include" });
      if (!res.ok) throw new Error("Не удалось загрузить ссылку");
      return res.json();
    },
    enabled: testId !== null,
  });

  const mutation = useMutation({
    mutationFn: async (action: LinkAction) => {
      const res = action.method === "POST"
        ? await apiRequest("POST", `/api/tests/${testId}/public-link`, { groupId: action.groupId })
        : await apiRequest("DELETE", `/api/tests/${testId}/public-link`);
      return (await res.json()) as PublicLinkState;
    },
    onSuccess: (next) => {
      queryClient.setQueryData(queryKey, next);
      setReissuing(false);
      setPicked("");
    },
    onError: (e: Error) => toast({ tone: "error", title: "Ошибка", description: e.message }),
  });

  if (!test) return null;

  const url = data?.url ?? null;
  const published = data?.published ?? true;
  const group = data?.group ?? null;
  const groupOptions = (data?.groups ?? []).map((g) => ({ value: g.id, label: g.name }));

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast({ tone: "success", title: "Ссылка скопирована" });
    } catch {
      toast({ tone: "error", title: "Не удалось скопировать ссылку" });
    }
  }

  function startReissue() {
    setPicked(group?.id ?? "");
    setReissuing(true);
  }

  const groupSelect = (
    <Select
      size="m"
      fullWidth
      searchable
      label={<>Группа прохождений <span className="ou-field__lbl-req">*</span></>}
      placeholder="Выберите группу"
      emptyMessage="Групп не найдено"
      options={groupOptions}
      value={picked || undefined}
      onChange={setPicked}
      disabled={mutation.isPending}
      data-testid="public-link-group"
    />
  );

  let footer: ReactNode;
  let body: ReactNode;

  if (url && reissuing) {
    footer = (
      <>
        <Button variant="ghost" size="s" disabled={mutation.isPending} onClick={() => setReissuing(false)}>
          Отмена
        </Button>
        <Button
          variant="primary"
          size="s"
          leadingIcon={<RefreshCw size={14} />}
          disabled={!picked || mutation.isPending}
          onClick={() => mutation.mutate({ method: "POST", groupId: picked })}
          data-testid="public-link-reissue"
        >
          Выпустить
        </Button>
      </>
    );
    body = (
      <>
        <Text variant="body-m">Новая ссылка</Text>
        <Text variant="body-s" tone="muted">
          Старая ссылка перестанет работать. Начатые по ней прохождения больше не сохранятся.
        </Text>
        {groupSelect}
      </>
    );
  } else if (url) {
    footer = (
      <>
        <Button
          variant="ghost"
          size="s"
          leadingIcon={<Link2Off size={14} />}
          disabled={mutation.isPending}
          onClick={() => mutation.mutate({ method: "DELETE" })}
          data-testid="public-link-disable"
        >
          Выключить
        </Button>
        <Button
          variant="secondary"
          size="s"
          leadingIcon={<RefreshCw size={14} />}
          disabled={mutation.isPending}
          onClick={startReissue}
          data-testid="public-link-rotate"
        >
          Выпустить новую
        </Button>
        <Button variant="ghost" size="s" onClick={onClose}>
          Закрыть
        </Button>
      </>
    );
    body = (
      <>
        <Input
          size="m"
          fullWidth
          type="text"
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="Публичная ссылка"
          data-testid="public-link-url"
        />
        <div>
          <Button
            variant="primary"
            size="s"
            leadingIcon={<Copy size={14} />}
            onClick={() => void copy()}
            data-testid="public-link-copy"
          >
            Копировать
          </Button>
        </div>
        {group ? (
          <>
            <FormField label="Группа прохождений">
              <Text variant="body-m" data-testid="public-link-group-name">{group.name}</Text>
            </FormField>
            <Text variant="body-s" tone="muted">
              Кто угодно с этой ссылкой может пройти тест. Прохождения попадают в аналитику теста
              с группой «{group.name}».
            </Text>
          </>
        ) : (
          <Banner
            tone="warning"
            title="Группа не выбрана"
            description="Прохождения по этой ссылке не сохраняются. Чтобы они попадали в аналитику, выпустите новую ссылку с группой."
            data-testid="public-link-no-group"
          />
        )}
      </>
    );
  } else {
    footer = (
      <Button variant="ghost" size="s" onClick={onClose}>
        Закрыть
      </Button>
    );
    body = (
      <>
        <Text variant="body-m">Ссылка выключена</Text>
        {published ? (
          <>
            <Text variant="body-s" tone="muted">
              После включения любой, у кого есть ссылка, сможет пройти тест без входа. Прохождения
              попадут в аналитику теста с отметкой выбранной группы.
            </Text>
            {groupSelect}
          </>
        ) : (
          <Text variant="body-s" tone="muted">
            Ссылку можно выпустить только для опубликованного теста.
          </Text>
        )}
        <div>
          <Button
            variant="primary"
            size="s"
            leadingIcon={<Link2 size={14} />}
            disabled={!published || !picked || mutation.isPending || data === undefined}
            onClick={() => mutation.mutate({ method: "POST", groupId: picked })}
            data-testid="public-link-enable"
          >
            Включить
          </Button>
        </div>
      </>
    );
  }

  return (
    <ModalDialog open onClose={onClose} size="m" title="Публичная ссылка" footer={footer}>
      <Stack gap={3}>
        <Text variant="body-s" tone="muted">{test.title}</Text>
        {body}
      </Stack>
    </ModalDialog>
  );
}
