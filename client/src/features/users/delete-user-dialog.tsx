/**
 * @module features/users/delete-user-dialog
 * @description The user deletion dialog (design docs/specs/2026-12-23-user-deletion-design.md,
 * section 7; approved wireframe docs/wireframes/user-deletion.html, states dlg-owner,
 * dlg-plain, dlg-error). Before the irreversible step it names what goes to the successor,
 * what is removed and what stays anonymized, asks for the successor when there is something
 * to hand over, and waits for the typed confirmation — the email, or the name of an account
 * without one. A server refusal keeps what was typed and says why.
 *
 * Every line comes from `GET /api/users/:id/deletion-preview`: a zero line is not printed, a
 * block whose lines are all zero is not printed.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import { Banner, Button, Input, ModalDialog, Select, Spinner, Stack, Text, useToast } from "@skillum/ui-kit";
import { ROLE_LABELS } from "@/lib/roles";
import { plural } from "@/features/import/file-meta";
import type { Role } from "@shared/access";

/** Counts of the preview, as `server/storage/user-deletion-repository.ts` defines them. */
export interface UserDeletionCounts {
  ownership: { tests: number; topics: number; testFolders: number; media: number };
  access: {
    roles: number;
    contentGrants: number;
    topicGrants: number;
    links: number;
    resetTokens: number;
    savedFilters: number;
  };
  history: { attempts: number; scormAttempts: number; groups: number; assignments: number; records: number };
}

/** A person as the preview names them. */
interface PersonRef {
  id: string;
  name: string | null;
  email: string | null;
}

/** `GET /api/users/:id/deletion-preview`. */
interface DeletionPreview {
  user: PersonRef;
  counts: UserDeletionCounts;
  blocker: "self" | "configSuperadmin" | null;
  successors: PersonRef[];
  defaultSuccessorId: string | null;
}

/** A refusal of `DELETE /api/users/:id`, as the dialog shows it. */
interface Refusal {
  code: string | null;
  blocker: DeletionPreview["blocker"];
}

/** Props of {@link DeleteUserDialog}. */
export interface DeleteUserDialogProps {
  /** The user to delete; their stored roles name the «Будет снято» line. */
  user: { id: string; name: string | null; email: string | null; roles?: string[] } | null;
  /** The superadmin deleting, marked «(вы)» among the successors. */
  actorId: string | null;
  open: boolean;
  onClose(): void;
  /** Called after a successful deletion, once the user list is invalidated. */
  onDeleted(): void;
}

const BLOCKER_TEXT: Record<NonNullable<DeletionPreview["blocker"]>, string> = {
  self: "Себя удалить нельзя",
  configSuperadmin: "Учётка из настроек сервера",
};

const BLOCKER_DESCRIPTION: Record<NonNullable<DeletionPreview["blocker"]>, string> = {
  self: "Свою учётку удаляет другой суперадминистратор.",
  configSuperadmin: "Учётка суперадминистратора из настроек сервера заводится заново при каждом запуске.",
};

const personLabel = (p: PersonRef) => p.name || p.email || p.id;

/** «4 теста, 2 темы, 1 папка тестов, 28 изображений» — only the non-zero parts. */
function ownershipLine(o: UserDeletionCounts["ownership"]): string {
  return [
    o.tests && plural(o.tests, ["тест", "теста", "тестов"]),
    o.topics && plural(o.topics, ["тема", "темы", "тем"]),
    o.testFolders && plural(o.testFolders, ["папка тестов", "папки тестов", "папок тестов"]),
    o.media && plural(o.media, ["изображение", "изображения", "изображений"]),
  ].filter(Boolean).join(", ");
}

function accessLines(a: UserDeletionCounts["access"], roles: readonly string[]): string[] {
  const names = roles.map((r) => `«${ROLE_LABELS[r as Role] ?? r}»`);
  const grants = [
    a.contentGrants && plural(a.contentGrants, ["доступ", "доступа", "доступов"]) + " к чужим тестам и папкам",
    a.topicGrants && plural(a.topicGrants, ["доступ", "доступа", "доступов"]) + " к теме",
  ].filter(Boolean).join(", ");
  return [
    names.length > 0 && `${names.length === 1 ? "Роль" : "Роли"} ${names.join(", ")}`,
    grants,
    a.links && plural(a.links, ["личная ссылка", "личные ссылки", "личных ссылок"]) + " на прохождение",
    a.savedFilters &&
      plural(a.savedFilters, ["сохранённый срез или фильтр", "сохранённых среза и фильтра", "сохранённых срезов и фильтров"]),
  ].filter((line): line is string => Boolean(line));
}

function historyLines(h: UserDeletionCounts["history"]): string[] {
  const passages = h.attempts + h.scormAttempts;
  const membership = [
    h.groups && `Членство в ${plural(h.groups, ["группе", "группах", "группах"])}`,
    h.assignments && plural(h.assignments, ["назначение", "назначения", "назначений"]),
  ].filter(Boolean).join(" и ");
  return [
    passages > 0 &&
      `${plural(passages, ["прохождение", "прохождения", "прохождений"])} — в статистике под именем «Удалённый пользователь»`,
    membership,
    h.records > 0 &&
      `${plural(h.records, ["запись", "записи", "записей"])} истории: создал, опубликовал, прокомментировал`,
  ].filter((line): line is string => Boolean(line));
}

/** The typed confirmation, the same rule as the server's: email case-insensitive, name exact. */
function confirms(user: PersonRef, typed: string): boolean {
  const value = typed.trim();
  if (value === "") return false;
  if (user.email) return value.toLowerCase() === user.email.trim().toLowerCase();
  return value === (user.name ?? "").trim();
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Stack gap={2}>
      <Text variant="body-s" weight="semibold">{title}</Text>
      {children}
    </Stack>
  );
}

function Lines({ lines }: { lines: string[] }) {
  return (
    <ul className="ou-list ou-list--bulleted ou-text ou-text--body-s">
      {lines.map((line) => <li key={line}>{line}</li>)}
    </ul>
  );
}

/**
 * The deletion dialog of one user.
 *
 * @param props see {@link DeleteUserDialogProps}
 */
export function DeleteUserDialog(props: DeleteUserDialogProps) {
  const { user, open } = props;
  const queryClient = useQueryClient();
  const { push: toast } = useToast();
  const [typed, setTyped] = useState("");
  const [successorId, setSuccessorId] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: preview, isLoading } = useQuery<DeletionPreview>({
    // Not under ["/api/users"]: the deletion invalidates that prefix while the dialog is still
    // mounted, and the refetch would ask about a user that no longer exists (404).
    queryKey: ["user-deletion-preview", user?.id],
    queryFn: async () => {
      const res = await fetch(`/api/users/${user!.id}/deletion-preview`, { credentials: "include" });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    enabled: open && Boolean(user),
    staleTime: 0,
  });

  const close = () => {
    setTyped("");
    setSuccessorId(null);
    setRefusal(null);
    props.onClose();
  };

  const target = preview?.user ?? (user ? { id: user.id, name: user.name, email: user.email } : null);
  const blocker = refusal?.blocker ?? preview?.blocker ?? null;
  const owns = preview ? Object.values(preview.counts.ownership).some((n) => n > 0) : false;
  const chosen = successorId ?? preview?.defaultSuccessorId ?? null;
  const ready = Boolean(preview && target && !blocker && confirms(target, typed) && (!owns || chosen));

  const remove = async () => {
    if (!user || !ready) return;
    setBusy(true);
    setRefusal(null);
    try {
      const res = await fetch(`/api/users/${user.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ successorId: owns ? chosen : null, confirm: typed }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as Partial<Refusal>;
        setRefusal({ code: body.code ?? null, blocker: body.blocker ?? null });
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      toast({ tone: "success", title: "Пользователь удалён" });
      setTyped("");
      setSuccessorId(null);
      props.onDeleted();
    } catch {
      setRefusal({ code: null, blocker: null });
    } finally {
      setBusy(false);
    }
  };

  const successorOptions = (preview?.successors ?? [])
    .slice()
    .sort((a, b) => Number(b.id === props.actorId) - Number(a.id === props.actorId))
    .map((p) => ({ value: p.id, label: p.id === props.actorId ? `${personLabel(p)} (вы)` : personLabel(p) }));
  const chosenPerson = preview?.successors.find((p) => p.id === chosen);
  const badSuccessor = refusal?.code === "bad_successor";

  const refusalText = (): { title: string; description: string } | null => {
    if (blocker) return { title: BLOCKER_TEXT[blocker], description: BLOCKER_DESCRIPTION[blocker] };
    if (!refusal) return null;
    if (badSuccessor) {
      return {
        title: "Пользователь не удалён",
        description: `${chosenPerson ? personLabel(chosenPerson) : "Выбранный преемник"} больше не может владеть тестами. Выберите другого преемника.`,
      };
    }
    if (refusal.code === "confirm_mismatch") {
      return { title: "Пользователь не удалён", description: "Подтверждение не совпало с учёткой." };
    }
    return { title: "Пользователь не удалён", description: "Сервер не ответил. Попробуйте ещё раз." };
  };
  const banner = refusalText();
  const byEmail = Boolean(target?.email);
  const accessList = preview ? accessLines(preview.counts.access, user?.roles ?? []) : [];
  const historyList = preview ? historyLines(preview.counts.history) : [];

  return (
    <ModalDialog
      open={open}
      onClose={close}
      size="m"
      title="Удалить пользователя навсегда?"
      description={target ? [target.name, target.email].filter(Boolean).join(" · ") : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={close}>Отмена</Button>
          {!blocker && (
            <Button variant="destructive" disabled={!ready || busy} onClick={() => void remove()}>
              Удалить навсегда
            </Button>
          )}
        </>
      }
    >
      {isLoading || !preview ? (
        <Stack align="center"><Spinner size="m" /></Stack>
      ) : (
        <Stack gap={5}>
          {banner && (
            <Banner
              tone="error"
              variant="subtle"
              icon={<CircleAlert size={18} />}
              title={banner.title}
              description={banner.description}
            />
          )}
          {!blocker && (
            <>
              {owns && (
                <Block title="Будет передано">
                  <Text variant="body-s">{ownershipLine(preview.counts.ownership)}</Text>
                  <Select
                    label="Кому передать"
                    size="m"
                    fullWidth
                    searchable
                    options={successorOptions}
                    value={chosen ?? undefined}
                    placeholder="Выберите преемника"
                    onChange={(value) => {
                      setSuccessorId(value);
                      if (badSuccessor) setRefusal(null);
                    }}
                    error={badSuccessor ? "Не может принять владение" : undefined}
                  />
                </Block>
              )}
              {accessList.length > 0 && <Block title="Будет снято"><Lines lines={accessList} /></Block>}
              {historyList.length > 0 && <Block title="Останется обезличенным"><Lines lines={historyList} /></Block>}
              <div>
                <label className="typed-confirm__label" htmlFor="del-user-input">
                  {byEmail ? "Введите почту пользователя для подтверждения:" : "Введите имя пользователя для подтверждения:"}
                </label>
                <div className="typed-confirm__name-block" aria-hidden="true">
                  {byEmail ? target!.email : target!.name}
                </div>
                <Input
                  id="del-user-input"
                  size="m"
                  fullWidth
                  type="text"
                  placeholder={byEmail ? "Введите почту…" : "Введите имя…"}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                />
                <p className="typed-confirm__hint">
                  {byEmail ? "Регистр не учитывается." : "Регистр учитывается."} Удаление нельзя отменить.
                </p>
              </div>
            </>
          )}
        </Stack>
      )}
    </ModalDialog>
  );
}
