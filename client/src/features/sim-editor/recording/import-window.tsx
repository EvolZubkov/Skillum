/**
 * @module features/sim-editor/recording/import-window
 * @description The windows of the recording import, plan of the recording import, stage И2, task Р14, worded and laid
 * out as the accepted wireframe states:
 *
 * - **«Разбор записи»** (card 19.5): the line of the running stage with the time left, the bar, the stages under it,
 *   «Отменить»; a failure — the banner with the reason and «Закрыть».
 * - **«Импорт записи прохода»** (card 19.6): the strip of the device and the counts of the roles; the list of the rows,
 *   the frame of the selected row in the middle, its properties on the right; the summary and the buttons at the foot.
 *   Up to 1920 px wide; under 1440 px the list folds to a rail of miniatures with the role tags (card 19.7), the full
 *   list opens over the frame. Keys: ↑↓ — the next row, Esc — close.
 * - **«Закрыть импорт без создания сцен?»** (card 19.12): asked when the author changed something in the window.
 *
 * The tree of the list, the visits and the roles are task Р15, the drafts on the frame and «Добавить» task Р16, the
 * import itself task Р18: «Импортировать» is unavailable until then.
 */
import { useEffect, useMemo, useReducer, useState, type CSSProperties, type ReactNode } from "react";
import { Button, IconButton, ModalDialog, ProgressBar, Tag, Text } from "@skillum/ui-kit";
import { CommitInput } from "../inspector/fields";
import { Icon } from "../window/icons";
import { leftText, progressLine, stageLine } from "./analyse";
import type { Analysis } from "./analyse";
import {
  ROLE_TEXT,
  closeText,
  hasEdits,
  importModel,
  initialSession,
  nameField,
  planOf,
  roleCounts,
  roleDesc,
  rowHead,
  rowViews,
  sessionEdits,
  sessionReducer,
  windowDesc,
  type RowView,
} from "./import-session";
import { summaryLines } from "./plan";
import { useFrameImages, type ImportPhase } from "./use-recording-import";

/** The width of the browser window under which the list folds to a rail (card 19.7, decided 2026-12-25). */
export const NARROW_WIDTH = 1440;

/** The note of the window «Разбор записи» (card 19.5). */
const PARSING_NOTE = "Сценарий не изменится, пока вы не нажмёте «Импортировать» в окне импорта.";

/** Props of {@link ParsingDialog}. */
export interface ParsingDialogProps {
  phase: ImportPhase;
  /** «Отменить», Esc, «Закрыть» after a failure. */
  onClose: () => void;
}

/**
 * The window «Разбор записи» (card 19.5): shown while the analysis lasts longer than 1 s, and after a failure.
 *
 * @param p - The phase and the close.
 * @returns The window, or nothing.
 */
export function ParsingDialog({ phase, onClose }: ParsingDialogProps) {
  const open = (phase.kind === "parsing" && phase.shown) || phase.kind === "failed";
  if (!open) return null;
  const failed = phase.kind === "failed" ? phase : null;
  const progress = phase.kind === "parsing" ? phase.progress : null;
  return (
    <ModalDialog
      open
      onClose={onClose}
      closeOnBackdrop={false}
      size="m"
      icon={<Icon name="film" size={20} />}
      iconTone="info"
      title="Разбор записи"
      description={phase.desc}
      footer={failed
        ? <Button variant="primary" onClick={onClose}>Закрыть</Button>
        : <Button variant="secondary" onClick={onClose}>Отменить</Button>}
    >
      <div className="ou-stack ou-stack--gap-3">
        {failed ? (
          <div className="ou-banner ou-banner--error ou-banner--sm" role="alert">
            <span className="ou-banner__ico"><Icon name="circle-x" size={16} /></span>
            <div className="ou-banner__body">
              <div className="ou-banner__title">{failed.message}</div>
              {failed.advice && <div className="ou-banner__desc">{failed.advice}</div>}
            </div>
          </div>
        ) : (
          <>
            <div className="ou-stack ou-stack--gap-1">
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                <Text variant="body-s">{progress ? progressLine(progress) : ""}</Text>
                <span className="ou-grow" />
                <Text variant="body-s" tone="muted">{progress ? leftText(progress.leftMs) : ""}</Text>
              </div>
              <ProgressBar
                size="s"
                value={Math.round((progress?.share ?? 0) * 100)}
                hideHeader
                aria-label="Ход разбора записи"
              />
            </div>
            <div className="ou-stack ou-stack--gap-0">
              {(progress?.stages ?? []).map((s) => (
                <Text key={s.key} variant="caption" tone="muted">{stageLine(s)}</Text>
              ))}
            </div>
            <Text variant="body-s" tone="muted">{PARSING_NOTE}</Text>
          </>
        )}
      </div>
    </ModalDialog>
  );
}

/** Whether the browser window is narrower than {@link NARROW_WIDTH}; follows its resizing. */
function useNarrow(): boolean {
  const query = `(max-width: ${NARROW_WIDTH - 0.02}px)`;
  const get = () => typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  const [narrow, setNarrow] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [query]);
  return narrow;
}

/** Whether a key goes to a field the author types in, not to the window. */
function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/** The marks of the start and the final in a row (as the structure tree draws them). */
function EndMarks({ row }: { row: RowView }) {
  return (
    <>
      {row.start && (
        <span role="img" aria-label="Старт" title="Старт: первая сцена записи"
          style={{ display: "inline-flex", color: "var(--ou-accent-default)" }}>
          <Icon name="circle-play" size={16} />
        </span>
      )}
      {row.final && (
        <span role="img" aria-label="Финал" title="Финал: последняя новая сцена записи, «Завершить прогон» на входе"
          style={{ display: "inline-flex", color: "var(--ou-fg-muted)" }}>
          <Icon name="circle-stop" size={16} />
        </span>
      )}
    </>
  );
}

/** Props of {@link RowList}. */
interface RowListProps {
  rows: RowView[];
  selected: string;
  image: (frame: number) => string | undefined;
  onSelect: (row: string) => void;
}

/** The list of the rows (card 19.6): miniature, two lines, the marks and the tag of the role. */
function RowList({ rows, selected, image, onSelect }: RowListProps) {
  return (
    <ul className="ou-tree ou-tree--guides ou-tree--compact" role="tree" aria-label="Кадры записи">
      {rows.map((r) => {
        const sel = r.key === selected;
        const url = r.frame ? image(r.frame) : undefined;
        // A scene names itself: its row carries no role tag.
        const tagged = r.role !== "scene" && r.role !== "visit";
        return (
          <li key={r.key} className={`ou-tree__node is-leaf${sel ? " is-selected" : ""}`} role="treeitem"
            aria-selected={sel}>
            <div className="ou-tree__row" data-key={r.key} onClick={() => onSelect(r.key)}>
              <button type="button" className="ou-tree__toggle" tabIndex={-1} aria-label="Развернуть">
                <Icon name="chevron-right" size={12} />
              </button>
              {url ? <img className="tb-simed-thumb" src={url} alt="" /> : <span className="tb-simed-thumb" />}
              <span className="ou-tree__label" title={r.files ? `${r.name} · ${r.files}` : r.name}>
                <span className="tb-simed-reclabel">
                  <span>{r.name}</span>
                  {r.files && <span className="ou-text ou-text--caption ou-text--tone-muted">{r.files}</span>}
                </span>
              </span>
              <EndMarks row={r} />
              {tagged && <Tag size="s" tone={ROLE_TEXT[r.role].tone}>{ROLE_TEXT[r.role].tag}</Tag>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** A field of the properties with its label and the line under it, as the inspector lays them out. */
function Field(p: { label: string; desc?: string | null; msg?: string | null; children: ReactNode }) {
  return (
    <div className="ou-formfield">
      <span className="ou-formfield__lbl">{p.label}</span>
      {p.children}
      {p.desc && <div className="ou-formfield__desc">{p.desc}</div>}
      {p.msg && <div className="ou-formfield__msg ou-formfield__msg--warning">{p.msg}</div>}
    </div>
  );
}

/** Props of {@link ImportWindow}. */
export interface ImportWindowProps {
  file: string;
  analysis: Analysis;
  /** Closes the window without a trace. */
  onClose: () => void;
}

/**
 * The window «Импорт записи прохода» (cards 19.6, 19.7) and its question before closing (card 19.12).
 *
 * @param p - The file, the analysis and the close.
 * @returns The window.
 */
export function ImportWindow({ file, analysis, onClose }: ImportWindowProps) {
  const model = useMemo(() => importModel(analysis), [analysis]);
  const [session, dispatch] = useReducer(sessionReducer, null, () => {
    return initialSession(planOf(model, { own: new Map() }).rows);
  });
  const plan = useMemo(() => planOf(model, session), [model, session]);
  const rows = useMemo(() => rowViews(model, session, plan), [model, session, plan]);
  const current = rows.find((r) => r.key === session.selected) ?? rows[0];
  const edits = sessionEdits(session);
  const image = useFrameImages(analysis.archive);
  const narrow = useNarrow();
  const [overlay, setOverlay] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const requestClose = () => (hasEdits(edits) ? setConfirm(true) : onClose());
  const select = (row: string) => { dispatch({ type: "select", row }); setOverlay(false); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirm) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setConfirm(false); }
        return;
      }
      if (e.key === "Escape") {
        if (typing(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        if (overlay) setOverlay(false);
        else requestClose();
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey || typing(e.target)) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const at = rows.findIndex((r) => r.key === current?.key);
        const next = rows[at + (e.key === "ArrowDown" ? 1 : -1)];
        if (next) { e.preventDefault(); dispatch({ type: "select", row: next.key }); }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  const frame = current?.frame ? analysis.rec.frames.find((f) => f.id === current.frame) : undefined;
  const head = current ? rowHead(model, current) : null;
  const field = current ? nameField(model, session, plan, current) : null;
  const desc = current ? roleDesc(model, plan, current) : null;
  const url = frame ? image(frame.id) : undefined;
  const ar = frame ? frame.size.w / frame.size.h : 16 / 10;
  const gridClass = `tb-simed-recimport__grid${narrow ? " is-narrow" : ""}${narrow && overlay ? " is-overlay" : ""}`;

  return (
    <>
      <ModalDialog
        open
        onClose={requestClose}
        closeOnEsc={false}
        closeOnBackdrop={false}
        size="xl"
        className="tb-simed-preview tb-simed-recmodal"
        icon={<Icon name="film" size={20} />}
        iconTone="info"
        title="Импорт записи прохода"
        description={windowDesc(file, analysis.rec)}
        footerAlign="between"
        footer={(
          <>
            <div className="ou-stack ou-stack--gap-0">
              {summaryLines(plan, analysis.rec.name).map((l) => (
                <Text key={l} variant="body-s" tone="muted">{l}</Text>
              ))}
            </div>
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
              <Button variant="secondary" onClick={requestClose}>Отмена</Button>
              <Button variant="primary" leadingIcon={<Icon name="check" />} disabled>Импортировать</Button>
            </div>
          </>
        )}
      >
        <div className="tb-simed-recimport">
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2 ou-stack--wrap">
            {plan.devices.map((d) => (
              <div
                key={`${d.name}:${d.parts.join(",")}`}
                className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2"
              >
                <span className="tb-simed-phead__ico"><Icon name="monitor" size={16} /></span>
                <Text variant="body-s">{`Устройство: ${d.name} · сцена ${d.screen.w} × ${d.screen.h}`}</Text>
                {d.existing !== null && <Tag size="s" tone="success">совпадает с кадрами</Tag>}
              </div>
            ))}
            <span className="ou-grow" />
            <span className="ou-stack ou-stack--row ou-stack--gap-1 ou-stack--wrap">
              {roleCounts(analysis.roles.roles).map(({ role, count }) => (
                <Tag key={role} size="s" tone={ROLE_TEXT[role].tone}>{`${ROLE_TEXT[role].tag} · ${count}`}</Tag>
              ))}
            </span>
          </div>
          <div className="tb-simed-recimport__cols">
            <div className={gridClass}>
              <div className="tb-simed-recimport__list">
                {narrow && (
                  <div className="tb-simed-recrailhead">
                    <IconButton
                      icon={<Icon name="panel-left-open" size={16} />}
                      aria-label="Развернуть список поверх кадра"
                      title="Развернуть список поверх кадра"
                      size="s"
                      aria-pressed={overlay}
                      onClick={() => setOverlay((o) => !o)}
                    />
                    <Text variant="caption" tone="muted">{`Строк ${rows.length}`}</Text>
                  </div>
                )}
                <RowList rows={rows} selected={current?.key ?? ""} image={image} onSelect={select} />
              </div>
              <div className="tb-simed-recimport__frame">
                <div className="tb-simed-recview">
                  {frame && (
                    <div className="tb-simed-canvas" style={{ "--tb-rec-ar": String(ar) } as CSSProperties}>
                      {url && <img className="tb-simed-recimg" src={url} alt={`Кадр ${frame.id}`} />}
                    </div>
                  )}
                </div>
              </div>
              <div className="tb-simed-recimport__side">
                <div className="tb-simed-recimport__props">
                  {current && head && (
                    <div className="ou-stack ou-stack--gap-4">
                      <div className="ou-stack ou-stack--gap-0">
                        <div className="ou-stack ou-stack--row ou-stack--ai-baseline ou-stack--gap-2">
                          <h2 className="ou-text ou-text--heading-s">{head.title}</h2>
                          <Text variant="body-s" tone="muted">{head.meta}</Text>
                        </div>
                        {head.windowTitle && <Text variant="caption" tone="muted">{head.windowTitle}</Text>}
                      </div>
                      <Field label="Роль" desc={desc}>
                        <Text variant="body-s">{ROLE_TEXT[current.role].name}</Text>
                      </Field>
                      {field && (
                        <Field label={field.label} desc={field.desc} msg={field.taken}>
                          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                            <div className="ou-grow">
                              <CommitInput
                                value={field.value}
                                label={field.label}
                                onCommit={(v) => {
                                  const name = v.trim() === field.template ? "" : v;
                                  dispatch({ type: "name", row: current.key, name });
                                }}
                              />
                            </div>
                            {field.own ? (
                              <IconButton
                                icon={<Icon name="rotate-ccw" size={16} />}
                                aria-label="Вернуть название по шаблону"
                                title="Вернуть название по шаблону"
                                size="s"
                                onClick={() => dispatch({ type: "name", row: current.key, name: "" })}
                              />
                            ) : field.hint ? (
                              <IconButton
                                icon={<Icon name="app-window" size={16} />}
                                aria-label={`Взять название из заголовка окна: «${field.hint}»`}
                                title={`Взять название из заголовка окна: «${field.hint}»`}
                                size="s"
                                onClick={() => dispatch({ type: "name", row: current.key, name: field.hint! })}
                              />
                            ) : null}
                          </div>
                        </Field>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </ModalDialog>
      <ModalDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        closeOnEsc={false}
        size="m"
        icon={<Icon name="triangle-alert" size={20} />}
        iconTone="warning"
        title="Закрыть импорт без создания сцен?"
        description={`«${file}»`}
        footer={(
          <>
            <Button variant="secondary" autoFocus onClick={() => setConfirm(false)}>Вернуться к импорту</Button>
            <Button variant="destructive" onClick={() => { setConfirm(false); onClose(); }}>
              Закрыть без импорта
            </Button>
          </>
        )}
      >
        <div className="ou-stack ou-stack--gap-2">
          <Text variant="body-s">{closeText(edits)}</Text>
          <Text variant="body-s" tone="muted">
            Сценарий не изменится. Запись можно открыть снова — разбор начнётся с начала.
          </Text>
        </div>
      </ModalDialog>
    </>
  );
}
