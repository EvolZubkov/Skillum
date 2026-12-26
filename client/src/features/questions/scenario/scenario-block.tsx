/**
 * @module features/questions/scenario/scenario-block
 * @description The «Сценарий» block of the question drawer for the «Сценарий в ИС» type — the
 * approved wireframe `docs/wireframes/sim-scenario-question.html` (states s-sim-empty,
 * s-sim-loaded, s-sim-errors; and, for the editor window of plan Э2, s-sim-new, s-sim-unpublished,
 * s-sim-draft, s-sim-replace-draft, approved 2026-12-13).
 *
 * The scenario is made in the editor window («Открыть в редакторе», a new tab) or uploaded as
 * a ready archive. A question is saved without a scenario too; until a scenario is published the
 * block warns that the participant sees «Задание недоступно». When the editor holds a saved draft
 * the block says who saved it and when; replacing or deleting the scenario then asks first, because
 * the draft is deleted when the question is saved.
 *
 * The author uploads a `.scenario.zip`; the server checks the contract and, when there are no
 * errors, stores the images in the media library and answers with the question content. From
 * then on the scenario is named by its title, never by the file name: the file name is shown only
 * while an archive is rejected, because there is no scenario to name yet.
 *
 * «Тестовый прогон» plays the scenario full-screen with the same player a learner gets (`shared/sim`);
 * the author's run is not recorded anywhere.
 *
 * A question whose stored scenario cannot be read (an old file format) shows the reason above the
 * uploader, so the author knows why the block is empty and what to do: upload the archive again.
 */
import { useEffect, useRef, useState } from "react";
import { Download, MonitorPlay, Pencil, Play, Trash2, TriangleAlert, Upload } from "lucide-react";
import { Banner, Button, Cluster, FileItem, FileUploader, Label, ModalDialog, Stack, Tag, Text, useToast } from "@skillum/ui-kit";
import type { ScenarioInput } from "@shared/sim/upgrade";
import { summarizeScenario, type ScenarioSummary } from "@shared/sim/validate";
import { ScenarioRun, requestScenarioFullscreen } from "./scenario-run";
import { megabytes, plural, summaryTags } from "./scenario-summary";

/** The question content of the type: the scenario with media-library addresses. */
export interface ScenarioData {
  scenario: ScenarioInput;
}

/** What the archive route answers. */
interface ArchiveResponse {
  ok: boolean;
  errors: string[];
  warnings: string[];
  summary: ScenarioSummary | null;
  mediaBytes?: number;
  dataJson?: ScenarioData;
}

export interface ScenarioBlockProps {
  /** The accepted scenario, or `null` while none is uploaded. */
  value: ScenarioData | null;
  onChange: (next: ScenarioData | null) => void;
  /**
   * Address of the archive built from the SAVED question, or `null` when there is nothing saved
   * to download (a new question, or a scenario replaced and not saved yet).
   */
  downloadHref: string | null;
  /**
   * Why the stored scenario of the question cannot be read, or `null`: shown above the uploader
   * until the author uploads a new archive.
   */
  unreadable?: string | null;
  /** The saved question; `null` — a new one, not saved yet. */
  questionId?: string | null;
  /** «Открыть в редакторе»: the drawer saves a new question first, then opens the window in a new tab. */
  onOpenEditor?: () => void;
  /** The editor's saved draft of the question, if any. */
  draft?: ScenarioDraftInfo | null;
  /** Whether a rejected archive is shown: the question cannot be saved then. */
  onRejectedChange?: (rejected: boolean) => void;
  /** The author agreed that the editor's draft goes when the question is saved. */
  onDropDraft?: () => void;
}

/** The editor's saved draft of a question, as the block names it. */
export interface ScenarioDraftInfo {
  /** Who saved the draft. */
  savedBy: string | null;
  /** When; ISO time. */
  savedAt: string | null;
  /** When the published version was published, if known; ISO time. */
  publishedAt: string | null;
}

/**
 * A day and a time: «13.12 в 14:30» (`" в "`) or «13.12, 14:30» (`", "`).
 *
 * @param iso - The time.
 * @param sep - What stands between the day and the time.
 * @returns The label, or an empty string for no time.
 */
export function dayTime(iso: string | null, sep: " в " | ", "): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}${sep}${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The author's answer the block waits for: replacing or deleting the scenario over an editor draft. */
type Pending = { kind: "replace"; file: File } | { kind: "delete" };

/**
 * The scenario block: upload, accepted scenario, rejected archive.
 */
export function ScenarioBlock({
  value, onChange, downloadHref, unreadable = null, questionId = null, onOpenEditor, draft = null, onRejectedChange, onDropDraft,
}: ScenarioBlockProps) {
  const { push: toast } = useToast();
  const [uploading, setUploading] = useState(false);
  /** The last upload: its warnings stay with the accepted scenario, its errors replace it. */
  const [last, setLast] = useState<{ fileName: string; byteSize: number; response: ArchiveResponse } | null>(null);
  const [playing, setPlaying] = useState(false);
  const replaceInput = useRef<HTMLInputElement | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  /** The draft was already agreed to go: further replacements do not ask again. */
  const [draftDropped, setDraftDropped] = useState(false);
  const hasDraft = draft !== null && !draftDropped;

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/questions/scenario-archive", { method: "POST", body, credentials: "include" });
      const payload = (await res.json().catch(() => ({}))) as Partial<ArchiveResponse> & { error?: string };
      if (!res.ok && !Array.isArray(payload.errors)) {
        toast({ tone: "error", title: "Архив не принят", description: payload.error ?? `Ошибка ${res.status}` });
        return;
      }
      const response: ArchiveResponse = {
        ok: payload.ok === true,
        errors: payload.errors ?? [],
        warnings: payload.warnings ?? [],
        summary: payload.summary ?? null,
        mediaBytes: payload.mediaBytes,
        dataJson: payload.dataJson,
      };
      setLast({ fileName: file.name, byteSize: file.size, response });
      if (response.ok && response.dataJson) onChange(response.dataJson);
    } catch {
      toast({ tone: "error", title: "Архив не принят", description: "Не удалось отправить файл" });
    } finally {
      setUploading(false);
    }
  };

  /** A chosen archive: over an editor draft it asks first (s-sim-replace-draft). */
  const choose = (file: File) => {
    if (hasDraft) setPending({ kind: "replace", file });
    else void upload(file);
  };

  const rejected = last && !last.response.ok ? last : null;
  useEffect(() => { onRejectedChange?.(rejected !== null); }, [rejected !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  const summary = value ? summarizeScenario(value.scenario) : null;
  const warnings = value && last?.response.ok ? last.response.warnings : [];
  const stage = summary?.stage ? `сцена ${summary.stage.w} × ${summary.stage.h}` : null;
  const weight = value && last?.response.ok && last.response.mediaBytes ? megabytes(last.response.mediaBytes) : null;

  const replaceAction = {
    icon: <Upload size={16} aria-hidden="true" />,
    ariaLabel: "Заменить архив",
    onClick: () => replaceInput.current?.click(),
  };
  const removeAction = {
    icon: <Trash2 size={16} aria-hidden="true" />,
    ariaLabel: value ? "Удалить сценарий" : "Удалить архив",
    danger: true,
    onClick: () => {
      if (value && hasDraft) { setPending({ kind: "delete" }); return; }
      setLast(null);
      onChange(null);
    },
  };

  /** The author agreed: the editor draft goes when the question is saved. */
  const confirmPending = () => {
    const p = pending;
    setPending(null);
    if (!p) return;
    setDraftDropped(true);
    onDropDraft?.();
    if (p.kind === "replace") void upload(p.file);
    else { setLast(null); onChange(null); }
  };

  const openEditor = onOpenEditor ? (
    <Button
      variant="secondary"
      size="s"
      leadingIcon={<Pencil size={14} aria-hidden="true" />}
      onClick={onOpenEditor}
      data-testid="scenario-open-editor"
    >
      Открыть в редакторе
    </Button>
  ) : null;
  const draftBy = draft?.savedBy?.trim();
  const draftAt = dayTime(draft?.savedAt ?? null, " в ");
  const publishedAt = dayTime(draft?.publishedAt ?? null, ", ");

  return (
    <Stack gap={2} data-testid="scenario-block">
      <Label>Сценарий</Label>
      {/* The replace action of the card opens the same picker as the uploader. */}
      <input
        ref={replaceInput}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) choose(file);
        }}
        data-testid="scenario-replace-input"
      />

      {!value && !rejected && unreadable && (
        <Banner tone="warning" variant="subtle" title={unreadable} data-testid="scenario-unreadable" />
      )}

      {!value && !rejected && questionId && !unreadable && (
        <Banner
          tone="warning"
          variant="subtle"
          title="Сценарий ещё не опубликован"
          description={`${hasDraft && draftAt ? `Черновик сохранён ${draftAt}. ` : ""}Пока сценарий не опубликован в редакторе, участник вместо задания увидит «Задание недоступно».`}
          role="status"
          data-testid="scenario-unpublished"
        />
      )}

      {!value && !rejected && openEditor && (
        <>
          <div>{openEditor}</div>
          <Text variant="body-s" tone="muted">
            {!questionId
              ? "Вопрос сохранится, и редактор откроется в новой вкладке. Или загрузите готовый архив:"
              : hasDraft ? "Или загрузите готовый архив — он заменит черновик:" : "Или загрузите готовый архив:"}
          </Text>
        </>
      )}

      {!value && !rejected && (
        <FileUploader
          accept=".zip,application/zip"
          maxSizeMb={40}
          disabled={uploading}
          title={uploading ? "Проверка архива…" : "Перетащите архив сценария"}
          description=".scenario.zip · scenario.json и изображения media/ · до 40 МБ"
          cta="Выбрать файл"
          onFiles={(files) => { if (files[0]) choose(files[0]); }}
          data-testid="scenario-uploader"
        />
      )}

      {rejected && (
        <Stack gap={2}>
          <FileItem
            name={rejected.fileName}
            kind="zip"
            meta={`Архив сценария · ${megabytes(rejected.byteSize)} · не принят`}
            actions={[replaceAction, removeAction]}
            data-testid="scenario-rejected"
          />
          <Banner
            tone="error"
            variant="subtle"
            title={`Архив не принят: ${plural(rejected.response.errors.length, ["ошибка", "ошибки", "ошибок"])}`}
            data-testid="scenario-errors"
          >
            <ul className="ou-list--bulleted">
              {rejected.response.errors.map((error) => <li key={error}>{error}</li>)}
            </ul>
          </Banner>
          {rejected.response.warnings.length > 0 && (
            <Banner tone="warning" variant="subtle" title={`Предупреждения: ${rejected.response.warnings.length}`}>
              {rejected.response.warnings.map((warning) => <Text key={warning} variant="body-s">{warning}</Text>)}
            </Banner>
          )}
        </Stack>
      )}

      {value && summary && !rejected && (
        <Stack gap={2}>
          <FileItem
            name={summary.title}
            kind="other"
            thumb={<MonitorPlay size={18} aria-label="Сценарий" />}
            meta={["Сценарий", summary.system, stage, weight].filter(Boolean).join(" · ")}
            actions={[
              replaceAction,
              ...(downloadHref
                ? [{
                    icon: <Download size={16} aria-hidden="true" />,
                    ariaLabel: "Скачать архив",
                    onClick: () => { window.location.href = downloadHref; },
                  }]
                : []),
              removeAction,
            ]}
            data-testid="scenario-accepted"
          />
          {hasDraft && (
            <Banner
              tone="info"
              variant="subtle"
              title="Есть неопубликованные изменения"
              description={`${["Черновик сохранён", draftAt].filter(Boolean).join(" ")}${draftBy ? `, автор — ${draftBy}` : ""}. Участники получают ${publishedAt ? `версию от ${publishedAt}` : "опубликованную версию"} — её показывают сводка и «Тестовый прогон».`}
              role="status"
              data-testid="scenario-draft"
            />
          )}
          <Cluster gap={1} wrap>
            {summaryTags(summary).map((tag) => <Tag key={tag} size="s">{tag}</Tag>)}
          </Cluster>
          {warnings.length > 0 && (
            <Banner tone="warning" variant="subtle" title={`Предупреждения: ${warnings.length}`} data-testid="scenario-warnings">
              {warnings.map((warning) => <Text key={warning} variant="body-s">{warning}</Text>)}
            </Banner>
          )}
          <Cluster gap={2} wrap>
            {openEditor}
            <Button
              variant="secondary"
              size="s"
              leadingIcon={<Play size={14} aria-hidden="true" />}
              onClick={() => {
                requestScenarioFullscreen();
                setPlaying(true);
              }}
              data-testid="scenario-play"
            >
              Тестовый прогон
            </Button>
          </Cluster>
        </Stack>
      )}

      <ModalDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        size="m"
        icon={<TriangleAlert size={20} aria-hidden="true" />}
        iconTone="warning"
        title={pending?.kind === "delete" ? "Удалить сценарий?" : "Заменить сценарий архивом?"}
        description={`${pending?.kind === "replace" ? `Сценарий вопроса заменит архив «${pending.file.name}». ` : ""}Неопубликованный черновик редактора${draftAt ? ` от ${dayTime(draft?.savedAt ?? null, ", ")}` : ""}${draftBy ? ` (${draftBy})` : ""} будет удалён при сохранении вопроса.`}
        footer={(
          <>
            <Button variant="secondary" onClick={() => setPending(null)}>Отмена</Button>
            <Button variant="primary" onClick={confirmPending} data-testid="scenario-confirm-replace">
              {pending?.kind === "delete" ? "Удалить" : "Заменить"}
            </Button>
          </>
        )}
      />

      {playing && value && (
        <ScenarioRun
          scenario={value.scenario}
          caption="Проверка сценария · результат не сохраняется"
          resultDialog
          onClose={() => setPlaying(false)}
          closeOnFullscreenExit
        />
      )}
    </Stack>
  );
}
