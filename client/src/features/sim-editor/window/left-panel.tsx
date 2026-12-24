/**
 * @module features/sim-editor/window/left-panel
 * @description The left panel of the editor window, two foldable parts as the side bar of VS Code
 * (decision 38; cards 3.1, 3.2): the scenario on top with the tabs «Структура» and «Реакции», the
 * images below. Folded, the scenario is one row «Сценарий · N сцен» and the images take the whole
 * height; the two parts are never folded at once. The images part (stage Э3, card 12.1) is the folder tree of the
 * gallery: folders open as a tree, each image a row with its thumbnail and the number of scenes that use it, images
 * outside any folder at the root, files loading into a folder as rows with their share. An image row is dragged onto
 * the canvas (a new element), onto a scene of the structure tree (a new scene) or onto a folder row (moved there);
 * files dropped on a folder row load into it. A double click opens a folder, or the folder of an image, in the gallery;
 * a right click on a folder opens its menu (card 12.23). «Связать с папкой…» links the gallery to a folder on the disk
 * (card 12.10): the part shows the link with «Завершить»; a link waiting for the browser's access shows «Возобновить»
 * and «Завершить» (card 12.26); where the browser cannot, the button is off with the reason (card 12.19). The «Реакции»
 * tab (plan Э4, task 4) lists the events of the scenes with their branches (cards 6.1–6.14).
 */
import { useState, type ReactNode } from "react";
import { Button, IconButton, Tabs, Text, Tooltip, Tree, type TreeNodeData } from "@skillum/ui-kit";
import type { MediaItem, Scenario } from "@shared/sim/contract";
import { elementMediaIds } from "@shared/sim/scroll";
import { CommitInput } from "../inspector/fields";
import { draggingFiles, draggingMedia, MEDIA_DRAG, startMediaDrag } from "../gallery/gallery-view";
import { childFolders, imagesIn } from "../gallery/media-model";
import type { LoadingFile } from "../start/start-view";
import { LINK_OFF_TIP } from "../media/linked-folder";
import { Icon } from "./icons";
import { plural } from "./save-status";
import { scenesWord } from "./statusbar";
import type { PanelPrefs } from "./panels";

/** Props of {@link LeftPanel}. */
export interface LeftPanelProps {
  scenario: Scenario;
  /** The address of an image file for a thumbnail. */
  mediaUrl: (file: string) => string;
  prefs: PanelPrefs;
  /** The «Структура» tab: the scenario tree. */
  structure: ReactNode;
  /** The «Реакции» tab: the events of the scenes. */
  reactions?: ReactNode;
  /** The open tab. */
  tab?: LeftTab;
  onTab?: (tab: LeftTab) => void;
  /** Height of the open images part, as a CSS length. */
  imagesHeight?: string;
  onTogglePart: (part: "scenario" | "images") => void;
  onOpenGallery: () => void;
  /** Starts resizing the images part from the splitter. */
  onImagesSplitter?: (e: React.PointerEvent<HTMLDivElement>) => void;
  /** The selected image or folder of the images part. */
  selected?: { kind: "media"; id: string } | { kind: "folder"; id: string } | null;
  /** Files loading, and the folder they go to. */
  loading?: { folder: string | undefined; files: LoadingFile[] };
  /** The folder being named in place. */
  renamingFolder?: string | null;
  onSelectMedia?: (media: string) => void;
  onSelectFolder?: (folder: string) => void;
  /** A double click: the folder in the gallery. */
  onOpenFolder?: (folder: string) => void;
  /** A right click on a folder: its menu (card 12.23). */
  onFolderMenu?: (folder: string, at: { x: number; y: number }) => void;
  /** A double click on an image: its folder in the gallery, the image selected. */
  onOpenMedia?: (media: string) => void;
  onNewFolder?: () => void;
  onUpload?: () => void;
  onMoveMedia?: (media: string, folder: string) => void;
  onFiles?: (files: File[], folder: string) => void;
  /** Applies a folder name; a string is the message under the field. */
  onRenameFolder?: (folder: string, title: string) => string | null;
  onRenameFolderEnd?: () => void;
  /** The linked folder (card 12.10); without it the button is off as of a later stage. */
  link?: {
    supported: boolean;
    name: string | null;
    /** The folder whose link waits for access (card 12.26). */
    paused?: string | null;
    count: number;
    busy: boolean;
    onLink: () => void;
    onResume?: () => void;
    onFinish: () => void;
  };
}

/** The tabs of the scenario part. */
export type LeftTab = "structure" | "reactions";

/** The tip of an image row: where it can be dragged (card 12.1). */
export const IMAGE_ROW_HINT = "Перетащите на холст — новый элемент; на сцену в дереве — новая сцена; на строку bg — заменить скриншот";

/** A row of the images part. */
type ImageRow =
  | { kind: "folder"; id: string; title: string }
  | { kind: "media"; media: MediaItem }
  | { kind: "loading"; file: LoadingFile }
  | { kind: "none" };

/**
 * How many scenes of the scenario use each image as an element.
 *
 * @param s - The scenario.
 * @returns Image id to number of scenes.
 */
export function scenesPerImage(s: Scenario): Map<string, number> {
  const out = new Map<string, number>();
  for (const v of s.variants) {
    for (const sc of v.scenes) {
      for (const media of new Set((sc.elements ?? []).flatMap(elementMediaIds))) out.set(media, (out.get(media) ?? 0) + 1);
    }
  }
  return out;
}

/** The left panel. */
export function LeftPanel(p: LeftPanelProps) {
  const sceneCount = p.scenario.variants.reduce((n, v) => n + v.scenes.length, 0);
  const uses = scenesPerImage(p.scenario);
  const s = p.scenario;
  const [closed, setClosed] = useState<string[]>([]);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const mediaNode = (m: MediaItem): TreeNodeData<ImageRow> => ({ id: `m:${m.id}`, label: m.title, meta: `сцен ${uses.get(m.id) ?? 0}`, data: { kind: "media", media: m } });
  const folderNodes = (parent: string | undefined): TreeNodeData<ImageRow>[] => childFolders(s, parent).map((f) => ({
    id: `f:${f.id}`,
    label: f.title,
    meta: String(imagesIn(s, f.id).length),
    data: { kind: "folder", id: f.id, title: f.title },
    children: [
      ...folderNodes(f.id),
      ...imagesIn(s, f.id).map(mediaNode),
      ...(p.loading && p.loading.folder === f.id ? p.loading.files.map((u): TreeNodeData<ImageRow> => ({ id: `u:${u.name}`, label: u.name, meta: `${u.pct} %`, data: { kind: "loading", file: u } })) : []),
    ],
  }));
  const rootLoading = p.loading && p.loading.folder === undefined
    ? p.loading.files.map((u): TreeNodeData<ImageRow> => ({ id: `u:${u.name}`, label: u.name, meta: `${u.pct} %`, data: { kind: "loading", file: u } }))
    : [];
  const images: TreeNodeData<ImageRow>[] = s.media.length || (s.mediaFolders ?? []).length || rootLoading.length
    ? [...folderNodes(undefined), ...imagesIn(s, undefined).map(mediaNode), ...rootLoading]
    : [{ id: "__none", label: "Изображений пока нет", data: { kind: "none" } }];
  const allFolders = (s.mediaFolders ?? []).map((f) => `f:${f.id}`);
  const expanded = allFolders.filter((k) => !closed.includes(k));
  const selKey = p.selected ? `${p.selected.kind === "media" ? "m" : "f"}:${p.selected.id}` : null;
  const open = p.prefs.imagesOpen;

  const scenarioPart = p.prefs.scenarioFolded ? (
    <section className="tb-simed-pane is-collapsed" aria-label="Сценарий">
      <div className="tb-simed-pane__head">
        <IconButton icon={<Icon name="chevron-right" size={14} />} aria-label="Развернуть сценарий" title="Развернуть сценарий" size="xs" onClick={() => p.onTogglePart("scenario")} />
        <Text variant="body-s" weight="semibold">Сценарий</Text>
        <span className="ou-tree__meta">{scenesWord(sceneCount)}</span>
      </div>
    </section>
  ) : (
    <section className="tb-simed-pane" aria-label="Сценарий">
      <div className="tb-simed-pane__head">
        <IconButton icon={<Icon name="chevron-down" size={14} />} aria-label="Свернуть сценарий" title="Свернуть сценарий" size="xs" onClick={() => p.onTogglePart("scenario")} />
        <Tabs
          variant="underline"
          size="s"
          align="stretch"
          hidePanel
          listAriaLabel="Сценарий"
          value={p.tab ?? "structure"}
          onChange={(id: string) => p.onTab?.(id as LeftTab)}
          items={[{ id: "structure", label: "Структура" }, { id: "reactions", label: "Реакции", disabled: !p.reactions }]}
        />
      </div>
      <div className="tb-simed-pane__body">{(p.tab ?? "structure") === "reactions" && p.reactions ? p.reactions : p.structure}</div>
    </section>
  );

  return (
    <aside className="tb-simed-left" aria-label="Левая панель">
      {scenarioPart}
      <section
        className={`tb-simed-pane tb-simed-pane--images${open ? " is-open" : ""}${p.prefs.scenarioFolded ? " is-full" : ""}`}
        aria-label="Изображения"
        style={open && !p.prefs.scenarioFolded && p.imagesHeight ? ({ "--tb-images-h": p.imagesHeight } as React.CSSProperties) : undefined}
      >
        {open && !p.prefs.scenarioFolded && (
          <div
            className="tb-simed-splitter tb-simed-splitter--top"
            role="separator"
            aria-orientation="horizontal"
            aria-label="Высота панели изображений"
            tabIndex={0}
            onPointerDown={p.onImagesSplitter}
          />
        )}
        <div className="tb-simed-pane__head">
          <IconButton
            icon={<Icon name={open ? "chevron-down" : "chevron-right"} size={14} />}
            aria-label={open ? "Свернуть изображения" : "Развернуть изображения"}
            title={open ? "Свернуть изображения" : "Развернуть изображения"}
            size="xs"
            onClick={() => p.onTogglePart("images")}
          />
          <Text variant="body-s" weight="semibold">Изображения</Text>
          <span className="ou-tree__meta">{p.scenario.media.length}</span>
          <span className="ou-grow" />
          {open && (
            <>
              <IconButton icon={<Icon name="folder-plus" size={14} />} aria-label="Новая папка" title="Новая папка" size="xs" disabled={!p.onNewFolder} onClick={p.onNewFolder} />
              {p.link && !p.link.supported ? (
                <Tooltip content={LINK_OFF_TIP} wrap placement="left" className="tb-simed-linkoff">
                  <IconButton icon={<Icon name="folder-sync" size={14} />} aria-label="Связать с папкой…" size="xs" disabled />
                </Tooltip>
              ) : (
                <IconButton
                  icon={<Icon name="folder-sync" size={14} />}
                  aria-label="Связать с папкой…"
                  title={p.link?.name ? `Галерея связана с папкой «${p.link.name}»` : "Связать с папкой…"}
                  size="xs"
                  disabled={!p.link || !!p.link.name || !!p.link.paused || p.link.busy}
                  onClick={p.link?.onLink}
                />
              )}
            </>
          )}
          <IconButton icon={<Icon name="upload" size={14} />} aria-label="Загрузить изображения" title="Загрузить изображения" size="xs" disabled={!p.onUpload} onClick={p.onUpload} />
          <IconButton icon={<Icon name="layout-grid" size={14} />} aria-label="Открыть галерею (Alt+3)" title="Открыть галерею (Alt+3)" size="xs" onClick={p.onOpenGallery} />
        </div>
        {open && (
          <div className="tb-simed-pane__body">
            {p.link?.name && (
              <div className="ou-banner ou-banner--info ou-banner--sm">
                <span className="ou-banner__ico"><Icon name="folder-sync" /></span>
                <div className="ou-banner__body">
                  <div className="ou-banner__title">{`Связана с папкой «${p.link.name}»`}</div>
                  <div className="ou-banner__desc">{plural(p.link.count, ["файл", "файла", "файлов"])}</div>
                </div>
                <div className="ou-banner__actions">
                  <Button variant="ghost" size="s" onClick={p.link.onFinish}>Завершить</Button>
                </div>
              </div>
            )}
            {p.link?.paused && !p.link.name && (
              <div className="ou-banner ou-banner--warning ou-banner--sm" role="status">
                <span className="ou-banner__ico"><Icon name="folder-sync" /></span>
                <div className="ou-banner__body">
                  <div className="ou-banner__title">{`Связь с папкой «${p.link.paused}» приостановлена`}</div>
                  <div className="ou-banner__desc">Браузер просит заново разрешить доступ к папке</div>
                  <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--wrap">
                    <Button variant="secondary" size="s" onClick={p.link.onResume}>Возобновить</Button>
                    <Button variant="ghost" size="s" onClick={p.link.onFinish}>Завершить</Button>
                  </div>
                </div>
              </div>
            )}
            <Tree<ImageRow>
              aria-label="Изображения"
              density="compact"
              guides
              nodes={images}
              expandedKeys={expanded}
              onExpandChange={(keys) => setClosed(allFolders.filter((k) => !keys.includes(k)))}
              selectedKey={selKey}
              renderRow={(node, ctx) => {
                const r = node.data!;
                const leaf = !node.children?.length;
                if (r.kind === "none") return <div className="ou-tree__row"><Text variant="body-s" tone="muted">{node.label}</Text></div>;
                const drop = r.kind === "folder" ? {
                  onDragOver: (e: React.DragEvent) => {
                    if (!(draggingMedia(e) && p.onMoveMedia) && !(draggingFiles(e) && p.onFiles)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDropKey(node.id);
                  },
                  onDragLeave: () => setDropKey((k) => (k === node.id ? null : k)),
                  onDrop: (e: React.DragEvent) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDropKey(null);
                    const media = e.dataTransfer.getData(MEDIA_DRAG);
                    if (media) p.onMoveMedia?.(media, r.id);
                    else if (e.dataTransfer.files.length) p.onFiles?.(Array.from(e.dataTransfer.files), r.id);
                  },
                } : {};
                return (
                  <div
                    className={`ou-tree__row${dropKey === node.id ? " is-droptarget" : ""}`}
                    title={r.kind === "folder" ? "Двойной клик — открыть папку в галерее" : r.kind === "media" ? IMAGE_ROW_HINT : "Загружается"}
                    draggable={r.kind === "media"}
                    onDragStart={r.kind === "media" ? (e) => startMediaDrag(e, r.media.id) : undefined}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest(".ou-tree__toggle, .ou-field")) return;
                      if (r.kind === "media") p.onSelectMedia?.(r.media.id);
                      if (r.kind === "folder") p.onSelectFolder?.(r.id);
                    }}
                    onDoubleClick={() => {
                      if (r.kind === "media") p.onOpenMedia?.(r.media.id);
                      if (r.kind === "folder") p.onOpenFolder?.(r.id);
                    }}
                    onContextMenu={r.kind === "folder" && p.onFolderMenu ? (e) => {
                      e.preventDefault();
                      p.onFolderMenu?.(r.id, { x: e.clientX, y: e.clientY });
                    } : undefined}
                    {...drop}
                  >
                    <button
                      type="button"
                      className="ou-tree__toggle"
                      tabIndex={-1}
                      aria-label={ctx.isExpanded ? "Свернуть" : "Развернуть"}
                      {...(leaf ? {} : { "aria-expanded": ctx.isExpanded })}
                      onClick={(e) => { e.stopPropagation(); if (!leaf) ctx.toggleExpand(); }}
                    >
                      <Icon name="chevron-right" size={12} />
                    </button>
                    {r.kind === "media" && <img className="tb-simed-thumb" src={p.mediaUrl(r.media.file)} alt="" draggable={false} />}
                    {r.kind === "folder" && <span className="ou-tree__ico"><Icon name={ctx.isExpanded ? "folder-open" : "folder"} size={16} /></span>}
                    {r.kind === "loading" && <span className="ou-tree__ico"><Icon name="loader" size={16} /></span>}
                    {r.kind === "folder" && p.renamingFolder === r.id ? (
                      <CommitInput value={r.title} label="Имя папки" inPlace onCommit={(v) => p.onRenameFolder?.(r.id, v) ?? null} onDone={() => p.onRenameFolderEnd?.()} />
                    ) : (
                      <span className="ou-tree__label">{node.label}</span>
                    )}
                    {node.meta !== undefined && <span className="ou-tree__meta">{node.meta}</span>}
                  </div>
                );
              }}
            />
          </div>
        )}
      </section>
    </aside>
  );
}
