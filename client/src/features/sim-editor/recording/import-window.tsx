/**
 * @module features/sim-editor/recording/import-window
 * @description The windows of the recording import, plan of the recording import, stage И2, tasks Р14 and Р15, worded
 * and laid out as the accepted wireframe states:
 *
 * - **«Разбор записи»** (card 19.5): the line of the running stage with the time left, the bar, the stages under it,
 *   «Отменить»; a failure — the banner with the reason and «Закрыть».
 * - **«Импорт записи прохода»** (cards 19.6–19.8, 19.19–19.23, 19.26, 19.31, 19.35, 19.40, 19.41): the strip of the
 *   device and the counts of the roles; the tree of the rows (`./import-list`), the frame of the selected row or a
 *   candidate beside the image of its scene in the middle (`./import-center`), its properties on the right
 *   (`./import-side`); the summary and the buttons at the foot. Up to 1920 px wide; under 1440 px the list folds to a
 *   rail of miniatures with the role tags (card 19.7), the full list opens over the frame.
 * - **Keys.** ↑↓ — the next row, Shift+↑↓ — a range, Ctrl+A — every row, ←→ — fold and unfold, Alt+↑↓ — move the
 *   selected rows, F2 — rename in place, Shift+F10 — the menu of the row, Z — the loupe of the comparison, Ctrl+Z —
 *   take back the last edit, Esc — one row again, then close.
 * - **«Закрыть импорт без создания сцен?»** (card 19.12): asked when the author changed something in the window.
 *
 * A change of a role goes to the analysis again (`reanalyse`), the frame used in a scene is set at once. The drafts on
 * the frame and «Добавить» are task Р16, the import itself task Р18: «Импортировать» is unavailable until then.
 */
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Button, IconButton, ModalDialog, ProgressBar, Tag, Text } from "@skillum/ui-kit";
import { Icon } from "../window/icons";
import { item, type MenuCommand, type PopupEntry } from "../window/menus";
import { PopupMenu } from "../window/popup-menu";
import { leftText, progressLine, reanalyse, stageLine, type Analysis } from "./analyse";
import type { Difference } from "./compare";
import { CompareView, FrameView } from "./import-center";
import { RowTree } from "./import-list";
import {
  ROLE_TEXT,
  choiceOf,
  differenceRects,
  differenceWords,
  earlierScenes,
  eventLines,
  flatRows,
  frameDifference,
  multiLine,
  multiPath,
  nameField,
  returnRole,
  roleCounts,
  roleDesc,
  roleSelect,
  rowHead,
  rowOfFrame,
  sceneBlock,
  sceneOfKey,
  sceneSelect,
  selectedVisit,
  skipBlocked,
  treeRows,
  visitLines,
  windowDesc,
  type RoleKind,
  type VisitLine,
} from "./import-rows";
import {
  closeText,
  dropRows,
  firstRow,
  hasEdits,
  initialSession,
  moveRows,
  planOf,
  sameChoices,
  sessionEdits,
  sessionReducer,
  withImages,
  type ImportModel,
} from "./import-session";
import { Events, Field, Head, MultiPanel, NameInput, RoleField, SceneField, ScenePart, Visits } from "./import-side";
import { NameBook } from "./names";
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

/** The frame a stable key names, or null for a row of no one frame (a series, a scene of the scenario). */
function frameOfStable(key: string): number | null {
  const m = /^(?:scene@|frame:|element:)(\d+)$/.exec(key);
  return m ? Number(m[1]) : null;
}

/** Props of {@link ImportWindow}. */
export interface ImportWindowProps {
  file: string;
  analysis: Analysis;
  /** Closes the window without a trace. */
  onClose: () => void;
}

/**
 * The window «Импорт записи прохода» (cards 19.6–19.8, 19.19–19.23, 19.26, 19.31, 19.35, 19.40, 19.41) and its question
 * before closing (card 19.12).
 *
 * @param p - The file, the analysis and the close.
 * @returns The window.
 */
export function ImportWindow({ file, analysis: first, onClose }: ImportWindowProps) {
  const names = useMemo(() => new NameBook(), []);
  const baseModel = useMemo<ImportModel>(() => ({ analysis: first, names }), [first, names]);
  const [analysis, setAnalysis] = useState(first);
  const [session, dispatch] = useReducer(sessionReducer, null, () => initialSession(firstRow(baseModel)));
  const effective = useMemo(
    () => ({ ...analysis, roles: withImages(analysis.roles, session.images) }),
    [analysis, session.images],
  );
  const model = useMemo<ImportModel>(() => ({ analysis: effective, names }), [effective, names]);
  const plan = useMemo(() => planOf(model, session), [model, session]);
  const tree = useMemo(() => treeRows(model, session, plan), [model, session, plan]);
  const all = useMemo(() => flatRows(tree), [tree]);
  const visible = useMemo(() => flatRows(tree, session.collapsed), [tree, session.collapsed]);
  const edits = sessionEdits(session);
  const image = useFrameImages(analysis.archive);
  const narrow = useNarrow();
  const [overlay, setOverlay] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [menu, setMenu] = useState<{ row: string; at: { x: number; y: number } } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [loupe, setLoupe] = useState({ on: false, k: 3 });
  const dragged = useRef<string[]>([]);
  const seq = useRef(0);

  // A change of a role goes to the analysis again; the latest change wins.
  useEffect(() => {
    if (sameChoices(session.choices, analysis.choices)) return;
    const n = ++seq.current;
    void reanalyse(analysis, { choices: session.choices, images: session.images }).then((next) => {
      if (n === seq.current) setAnalysis(next);
    });
  }, [session.choices]); // eslint-disable-line react-hooks/exhaustive-deps

  // A row that is gone after a change of roles hands the selection to the row its frame stands in now.
  const current = all.find((r) => r.key === session.selected)
    ?? (() => {
      const f = frameOfStable(session.selected);
      const k = f === null ? null : rowOfFrame(model, f);
      return all.find((r) => r.key === k) ?? all[0];
    })();
  const extra = session.extra.filter((k) => k !== current?.key && all.some((r) => r.key === k));
  const chosen = current ? [current.key, ...extra] : [];

  const requestClose = () => (hasEdits(edits) ? setConfirm(true) : onClose());
  const select = (row: string, mode: "one" | "toggle" | "range" = "one") => {
    dispatch({ type: "select", row, mode, visible: visible.map((r) => r.key) });
    if (mode === "one") setOverlay(false);
  };
  const move = (delta: -1 | 1) => {
    const keys = chosen.filter((k) => all.find((r) => r.key === k)?.fixed === null);
    const next = keys.length ? moveRows(model, session, keys, delta) : null;
    if (next) dispatch({ type: "order", order: next.order, moved: next.moved });
  };
  const pick = (frames: number[], value: RoleKind, scene: number | null) => {
    dispatch({ type: "role", choices: frames.map((f) => [f, choiceOf(baseModel, f, value, scene)]) });
  };
  const skipRows = (keys: string[]) => {
    for (const k of keys) {
      const sel = roleSelect(model, baseModel, k);
      if (sel && !skipBlocked(model, baseModel, k)) pick(sel.frames, "skip", null);
    }
  };
  const cropRow = (key: string) => {
    const f = frameOfStable(key);
    const sc = f === null ? null : sceneOfKey(model, key);
    if (f !== null && sc) dispatch({ type: "role", choices: [[f, choiceOf(baseModel, f, "fragment", sc.first)]] });
  };
  const nameOf = (key: string) => {
    const row = all.find((r) => r.key === key);
    return row ? nameField(model, session, plan, row)?.value ?? null : null;
  };
  const commitName = (key: string, v: string) => {
    const row = all.find((r) => r.key === key);
    const field = row ? nameField(model, session, plan, row) : null;
    if (!field) return;
    dispatch({ type: "name", row: key, name: v.trim() === field.template ? "" : v });
  };
  const drop = (target: string, after: boolean) => {
    const keys = dragged.current;
    dragged.current = [];
    if (!keys.length) return;
    const next = dropRows(model, session, keys, target, after);
    if (next) { dispatch({ type: "order", order: next.order, moved: next.moved }); return; }
    // A fragment dropped on another scene becomes a fragment of that scene (card 19.40).
    const one = keys.length === 1 && keys[0].startsWith("element:") ? Number(keys[0].slice(8)) : null;
    const host = tree.find((t) => t.key === target || t.kids.some((k) => k.key === target));
    const sc = host ? sceneOfKey(model, host.key) : null;
    if (one !== null && sc && earlierScenes(model, one).some((x) => x.first === sc.first)) {
      dispatch({ type: "role", choices: [[one, choiceOf(baseModel, one, "fragment", sc.first)]] });
    }
  };
  const runMenu = (command: MenuCommand) => {
    const row = menu?.row ?? current?.key;
    setMenu(null);
    if (!row) return;
    if (command === "recRowUp") move(-1);
    else if (command === "recRowDown") move(1);
    else if (command === "recRowCrop") cropRow(row);
    else if (command === "recRowSkip") skipRows(chosen.includes(row) ? chosen : [row]);
  };
  const menuEntries = (row: string): PopupEntry[] => {
    const r = all.find((x) => x.key === row);
    const fixed = r?.fixed ?? null;
    const crop = r?.role === "candidate" && model.analysis.roles.roles.get(r.frame)?.kind === "candidate";
    const skip = skipBlocked(model, baseModel, row);
    return [
      item("recRowUp", "Вы&ше", "arrow-up", { shortcut: "Alt+↑", ...(fixed ? { disabled: fixed } : {}) }),
      item("recRowDown", "&Ниже", "arrow-down", { shortcut: "Alt+↓", ...(fixed ? { disabled: fixed } : {}) }),
      { kind: "divider" },
      item("recRowCrop", "&Вырезать элемент", "crop",
        crop ? {} : { disabled: "Только у кандидата на замену: элемент уже вырезан" }),
      item("recRowSkip", "&Пропустить", "eye-off", skip ? { disabled: skip } : {}),
    ];
  };
  const openMenuAtRow = (row: string) => {
    const el = document.querySelector(`.tb-simed-recimport__list [data-key="${CSS.escape(row)}"]`);
    const b = el?.getBoundingClientRect();
    setMenu({ row, at: { x: b ? b.left + 24 : 0, y: b ? b.bottom : 0 } });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirm) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setConfirm(false); }
        return;
      }
      if (menu || renaming || typing(e.target)) return;
      // A select of the properties open: its own keys.
      if (document.querySelector(".ou-select__menu")) return;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.key === "Escape") {
        stop();
        if (overlay) setOverlay(false);
        else if (extra.length) dispatch({ type: "selectOne" });
        else requestClose();
        return;
      }
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && !e.altKey && (e.key === "z" || e.key === "я" || e.code === "KeyZ") && !e.shiftKey) {
        stop(); dispatch({ type: "undo" }); return;
      }
      if (ctrl && (e.key === "a" || e.key === "ф" || e.code === "KeyA")) {
        stop(); dispatch({ type: "selectAll", visible: visible.map((r) => r.key) }); return;
      }
      if ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu") {
        if (current) { stop(); openMenuAtRow(current.key); }
        return;
      }
      if (e.key === "F2" && current && nameOf(current.key) !== null) { stop(); setRenaming(current.key); return; }
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        stop(); move(e.key === "ArrowUp" ? -1 : 1); return;
      }
      if (ctrl || e.altKey) return;
      if ((e.key === "z" || e.key === "я" || e.code === "KeyZ") && compare) {
        stop(); setLoupe((l) => ({ ...l, on: !l.on })); return;
      }
      const at = visible.findIndex((r) => r.key === current?.key);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const next = visible[at + (e.key === "ArrowDown" ? 1 : -1)];
        if (next) { stop(); select(next.key, e.shiftKey ? "range" : "one"); }
        return;
      }
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && current) {
        const open = !session.collapsed.has(current.key);
        const fold = (to: boolean) => { stop(); dispatch({ type: "fold", row: current.key, open: to }); };
        if (e.key === "ArrowRight" && current.kids.length && !open) fold(true);
        else if (e.key === "ArrowLeft" && current.kids.length && open) fold(false);
        else if (e.key === "ArrowLeft") {
          const parent = tree.find((t) => t.kids.some((k) => k.key === current.key));
          if (parent) { stop(); select(parent.key); }
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  const visit = current ? selectedVisit(model, session, current.key) : null;
  const frameId = visit?.frame ?? current?.frame ?? 0;
  const frame = analysis.rec.frames.find((f) => f.id === frameId);
  const block = current ? sceneBlock(model, current.key, frameId) : null;
  const imageFrame = block ? analysis.rec.frames.find((f) => f.id === block.image) : undefined;
  const diff = block && block.kind === "candidate" ? frameDifference(model, block.image, frameId) : null;
  const compare = !!(block && block.kind === "candidate" && imageFrame && frame);
  const skipped = current?.role === "skip";
  const gridClass = `tb-simed-recimport__grid${narrow ? " is-narrow" : ""}${narrow && overlay ? " is-overlay" : ""}`;

  const side = (() => {
    if (!current) return { props: null, visits: null, scene: null };
    if (extra.length) {
      const no = (k: string) => all.findIndex((r) => r.key === k) + 1;
      const rows = [...chosen].sort((a, b) => no(a) - no(b));
      return {
        props: (
          <MultiPanel
            path={multiPath(rows.map(no), all.length)}
            rows={rows.map((k) => ({ no: no(k), line: multiLine(all.find((r) => r.key === k)!) }))}
            onUp={() => move(-1)}
            onDown={() => move(1)}
          />
        ),
        visits: null,
        scene: null,
      };
    }
    const head = rowHead(model, current, all, visit);
    const isReturn = !!visit && !visit.first;
    const roles = roleSelect(model, baseModel, current.key);
    const field = nameField(model, session, plan, current);
    const r = model.analysis.roles.roles.get(frameId);
    const sceneKind = r?.kind === "candidate" || r?.kind === "fragment" ? r.kind : null;
    const scenes = sceneKind && !isReturn ? sceneSelect(model, plan, frameId, sceneKind) : null;
    const sceneDesc = sceneKind === "fragment"
      ? "Фрагмент станет скрытым элементом этой сцены, клик, открывший его, — реакцией «Показать»"
      : r?.kind === "candidate" ? `Разбор: отличие ${differenceWords(r.difference)}` : null;
    const lines = visitLines(model, current.key);
    const events = visit ? eventLines(model, plan, visit) : [];
    const ret = isReturn && visit ? returnRole(model, plan, current, visit) : null;
    const props = (
      <div className="ou-stack ou-stack--gap-4">
        <Head head={head} path={!block} />
        {ret ? (
          <Field label="Роль" desc={ret.desc}><Text variant="body-s">{ret.text}</Text></Field>
        ) : roles ? (
          <RoleField
            select={roles}
            desc={roleDesc(model, plan, current)}
            onPick={(value) => {
              const target = value === "candidate" || value === "fragment"
                ? (scenes?.value ?? earlierScenes(model, roles.frames[0]).slice(-1)[0]?.first ?? null) : null;
              pick(roles.frames, value, target);
            }}
          />
        ) : (
          <Field label="Роль"><Text variant="body-s">{ROLE_TEXT[current.role].name}</Text></Field>
        )}
        {field && !isReturn && (
          <NameInput field={field} onName={(name) => dispatch({ type: "name", row: current.key, name })} />
        )}
        {scenes && (
          <SceneField
            value={scenes.value}
            options={scenes.options}
            desc={sceneDesc}
            image={image}
            onPick={(firstFrame) => pick([frameId], sceneKind!, firstFrame)}
          />
        )}
        {!block && lines.length <= 1 && (
          <Field label="События" desc={skipped ? "Действия на пропущенном кадре — в отчёт" : null}>
            <Events lines={events} />
          </Field>
        )}
      </div>
    );
    const onVisit = (l: VisitLine) => dispatch({ type: "visit", visit: l.visit.index, row: l.row });
    const visits = block || lines.length > 1
      ? <Visits lines={lines} current={visit?.index ?? null} events={events} onVisit={onVisit} />
      : null;
    const scene = block ? (
      <ScenePart
        block={block}
        onUse={() => {
          const sc = sceneOfKey(model, current.key);
          if (sc) dispatch({ type: "image", first: sc.first, frame: frameId });
        }}
        onCrop={() => cropRow(`frame:${frameId}`)}
      />
    ) : null;
    return { props, visits, scene };
  })();
  const hasBlock = side.visits !== null;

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
              {roleCounts(model).map(({ role, count }) => (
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
                    <Text variant="caption" tone="muted">{`Строк ${all.length}`}</Text>
                  </div>
                )}
                <RowTree
                  rows={tree}
                  selected={current?.key ?? ""}
                  extra={extra}
                  collapsed={session.collapsed}
                  image={image}
                  reordered={session.order !== null}
                  renaming={renaming}
                  nameOf={nameOf}
                  onSelect={select}
                  onFold={(row, open) => dispatch({ type: "fold", row, open })}
                  onMenu={(row, at) => setMenu({ row, at })}
                  onRename={setRenaming}
                  onCommitName={commitName}
                  onDrop={drop}
                  onDragStart={(row) => {
                    const movable = (k: string) => all.find((r) => r.key === k)?.fixed === null;
                    dragged.current = chosen.includes(row) ? chosen.filter(movable) : [row];
                  }}
                  onResetOrder={() => dispatch({ type: "order", order: null, moved: [] })}
                />
              </div>
              <div className="tb-simed-recimport__frame">
                {compare ? (
                  <CompareView
                    image={imageFrame!}
                    frame={frame!}
                    url={image}
                    rects={differenceRects(diff)}
                    note={compareNote(diff)}
                    loupe={loupe}
                    onLoupe={setLoupe}
                  />
                ) : (
                  <>
                    {skipped && (
                      <Text variant="body-s" tone="muted">
                        Кадр в сценарий не идёт: не загружается, ни сцены, ни кандидата не даёт
                      </Text>
                    )}
                    {frame && <FrameView frame={frame} url={image(frame.id)} dim={skipped} />}
                  </>
                )}
              </div>
              <div className={`tb-simed-recimport__side${hasBlock ? " has-block" : ""}`}>
                <div className="tb-simed-recimport__props">{side.props}</div>
                {hasBlock && <div className="tb-simed-recimport__visits">{side.visits}</div>}
                {side.scene && <div className="tb-simed-recimport__scene">{side.scene}</div>}
              </div>
            </div>
          </div>
        </div>
      </ModalDialog>
      {menu && (
        <PopupMenu
          label="Действия строки"
          entries={menuEntries(menu.row)}
          at={menu.at}
          onCommand={runMenu}
          onClose={() => setMenu(null)}
        />
      )}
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

/** The line over the comparison: «Отличается одна область 120 × 32 px», «Кадры различаются во многих местах». */
function compareNote(d: Difference | null): string {
  if (!d) return "Кадры не сравнить: один из них не читается";
  if (d.many) return "Кадры различаются во многих местах";
  if (!d.regions.length) return "Кадры совпадают";
  if (d.regions.length === 1) return `Отличается одна область ${d.regions[0].w} × ${d.regions[0].h} px`;
  return `Отличаются области: ${d.regions.length}`;
}
