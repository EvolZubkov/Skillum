/**
 * @module features/sim-editor/gallery/gallery-view
 * @description The «Галерея» view of the editor window, a file manager of the scenario's images (cards 12.3–12.8;
 * subsection 5.2): over the tiles «Назад» (Alt+←), «На уровень вверх» (Alt+↑), the breadcrumbs of the open folder,
 * the number of images, the preview size (Ctrl + the mouse wheel) and «Закрыть галерею» (Esc). The tiles are the
 * folders inside the open one, then the files loading into it, then its images. A click selects a tile, a double click
 * opens a folder or the preview of an image, the right click opens the menu of the image or of the folder (card
 * 12.23); a tile is dragged onto a
 * folder tile to move it there. Files dropped on the tiles area load into the open folder, on a folder tile — into
 * that folder.
 */
import { useEffect, useRef, useState } from "react";
import { Breadcrumbs, Button, FileTile, IconButton, ProgressBar, Text } from "@skillum/ui-kit";
import type { Scenario } from "@shared/sim/contract";
import { CommitInput } from "../inspector/fields";
import type { LoadingFile } from "../start/start-view";
import { Icon } from "../window/icons";
import { PopupMenu } from "../window/popup-menu";
import { plural } from "../window/save-status";
import { childFolders, folderOf, folderPath, imagesIn, mediaUses, ROOT_TITLE } from "./media-model";
import { sizeMenu, stepSize, TILE_SIZES, type TileSize } from "./menus";

/** The type of an image dragged inside the window: its id. */
export const MEDIA_DRAG = "application/x-tb-sim-media";

/** The image being dragged inside the window: a drag over the canvas cannot read the data, only its types. */
let dragged: string | null = null;

/**
 * Starts dragging an image of the window.
 *
 * @param e - The drag start.
 * @param media - The image id.
 */
export function startMediaDrag(e: React.DragEvent, media: string): void {
  dragged = media;
  e.dataTransfer.setData(MEDIA_DRAG, media);
  e.dataTransfer.effectAllowed = "copyMove";
  const end = () => { dragged = null; window.removeEventListener("dragend", end, true); };
  window.addEventListener("dragend", end, true);
}

/**
 * The image being dragged inside the window.
 *
 * @returns The image id, or `null`.
 */
export const draggedMedia = (): string | null => dragged;

/**
 * Whether a drag carries files from outside the browser.
 *
 * @param e - The drag event.
 * @returns `true` for files.
 */
export const draggingFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

/**
 * Whether a drag carries an image of the window.
 *
 * @param e - The drag event.
 * @returns `true` for an image.
 */
export const draggingMedia = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(MEDIA_DRAG);

/**
 * «3 изображения».
 *
 * @param n - The number.
 * @returns The words.
 */
export const imagesWord = (n: number) => plural(n, ["изображение", "изображения", "изображений"]);

/** Props of {@link GalleryView}. */
export interface GalleryViewProps {
  scenario: Scenario;
  /** The open folder; `undefined` — «Все изображения». */
  folder: string | undefined;
  /** The selected image. */
  selected: string | null;
  /** The selected folder tile. */
  selectedFolder: string | null;
  size: TileSize;
  canBack: boolean;
  /** The image being renamed in place (F2). */
  renaming: string | null;
  /** Files loading into the open folder. */
  loading: LoadingFile[];
  /** The upload report over the tiles. */
  report: React.ReactNode;
  mediaUrl: (file: string) => string;
  onSize: (s: TileSize) => void;
  onBack: () => void;
  onUp: () => void;
  onOpenFolder: (folder: string | undefined) => void;
  onClose: () => void;
  onSelect: (media: string) => void;
  onSelectFolder: (folder: string) => void;
  onPreview: (media: string) => void;
  onMenu: (media: string, at: { x: number; y: number }) => void;
  /** A right click on a folder tile: the folder's menu (card 12.23). */
  onFolderMenu?: (folder: string, at: { x: number; y: number }) => void;
  /** Applies a new name; a string is the message under the field. */
  onRename: (media: string, title: string) => string | null;
  onRenameEnd: () => void;
  onMove: (media: string, folder: string | undefined) => void;
  /** Files dropped: into the open folder, or onto a folder tile. */
  onFiles: (files: File[], folder: string | undefined) => void;
}

/** The gallery view. */
export function GalleryView(p: GalleryViewProps) {
  const s = p.scenario;
  const area = useRef<HTMLDivElement>(null);
  const [sizeAt, setSizeAt] = useState<{ x: number; y: number } | null>(null);
  const [dropOver, setDropOver] = useState(false);
  const [dropFolder, setDropFolder] = useState<string | null>(null);
  const sizeRef = useRef(p.size);
  sizeRef.current = p.size;
  const onSize = useRef(p.onSize);
  onSize.current = p.onSize;

  // Ctrl + the wheel makes the previews larger or smaller; the listener is not passive, so the page does not zoom.
  useEffect(() => {
    const el = area.current;
    if (!el) return undefined;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      if (e.deltaY !== 0) onSize.current(stepSize(sizeRef.current, e.deltaY < 0 ? -1 : 1));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const path = folderPath(s, p.folder);
  const crumbs = [
    { label: ROOT_TITLE, ...(path.length ? { onClick: (e: React.MouseEvent) => { e.preventDefault(); p.onOpenFolder(undefined); }, href: "#" } : {}) },
    ...path.map((f, i) => ({
      label: f.title,
      ...(i < path.length - 1 ? { onClick: (e: React.MouseEvent) => { e.preventDefault(); p.onOpenFolder(f.id); }, href: "#" } : {}),
    })),
  ];
  const folders = childFolders(s, p.folder);
  const images = imagesIn(s, p.folder);
  const sizeName = TILE_SIZES.find(([k]) => k === p.size)?.[1] ?? "";
  const title = folderOf(s, p.folder)?.title ?? ROOT_TITLE;

  /** Drop handlers of a folder tile: an image moves into it, files load into it. */
  const folderDrop = (id: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!draggingMedia(e) && !draggingFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setDropOver(false);
      setDropFolder(id);
    },
    onDragLeave: () => setDropFolder((x) => (x === id ? null : x)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDropFolder(null);
      const media = e.dataTransfer.getData(MEDIA_DRAG);
      if (media) p.onMove(media, id);
      else if (e.dataTransfer.files.length) p.onFiles(Array.from(e.dataTransfer.files), id);
    },
  });

  return (
    <>
      <div className="tb-simed-gallerybar">
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <IconButton icon={<Icon name="arrow-left" size={16} />} aria-label="Назад (Alt+←)" title="Назад (Alt+←)" size="s" disabled={!p.canBack} onClick={p.onBack} />
          <IconButton icon={<Icon name="arrow-up" size={16} />} aria-label="На уровень вверх (Alt+↑)" title="На уровень вверх (Alt+↑)" size="s" disabled={p.folder === undefined} onClick={p.onUp} />
          <Breadcrumbs aria-label="Хлебные крошки" items={crumbs} />
          <span className="ou-grow" />
          <span className="tb-simed-nowrap"><Text variant="body-s" tone="muted">{imagesWord(images.length)}</Text></span>
          <Button
            variant="ghost"
            size="s"
            title="Размер превью · Ctrl + колесо мыши — крупнее или мельче"
            aria-haspopup="menu"
            aria-expanded={sizeAt !== null}
            leadingIcon={<Icon name={p.size === "s" ? "list" : "layout-grid"} size={14} />}
            trailingIcon={<Icon name="chevron-down" size={14} />}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setSizeAt({ x: r.right - 220, y: r.bottom + 4 }); }}
          >
            {sizeName}
          </Button>
          <IconButton icon={<Icon name="x" size={16} />} aria-label="Закрыть галерею (Esc)" title="Закрыть галерею (Esc)" size="s" onClick={p.onClose} />
        </div>
      </div>
      {p.report}
      <div
        ref={area}
        className="tb-simed-tilesarea"
        role="listbox"
        aria-label={`Изображения папки «${title}»`}
        tabIndex={0}
        onDragOver={(e) => {
          if (!draggingFiles(e)) return;
          e.preventDefault();
          setDropOver(true);
        }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOver(false); }}
        onDrop={(e) => {
          if (!draggingFiles(e)) return;
          e.preventDefault();
          setDropOver(false);
          p.onFiles(Array.from(e.dataTransfer.files), p.folder);
        }}
      >
        <div className={`tb-simed-tiles tb-simed-tiles--${p.size}`}>
          {folders.map((f) => (
            <FileTile
              key={`f-${f.id}`}
              className={`tb-simed-tile${p.selectedFolder === f.id ? " is-selected" : ""}${dropFolder === f.id ? " is-droptarget" : ""}`}
              role="option"
              aria-selected={p.selectedFolder === f.id}
              title="Двойной клик — открыть папку"
              previewContent={<span className="tb-simed-tile__folder"><Icon name="folder" size={48} /></span>}
              name={f.title}
              meta={imagesWord(imagesIn(s, f.id).length)}
              onClick={() => p.onSelectFolder(f.id)}
              onDoubleClick={() => p.onOpenFolder(f.id)}
              onContextMenu={(e: React.MouseEvent) => { e.preventDefault(); p.onFolderMenu?.(f.id, { x: e.clientX, y: e.clientY }); }}
              {...folderDrop(f.id)}
            />
          ))}
          {p.loading.map((u) => (
            <FileTile
              key={`u-${u.name}`}
              className="tb-simed-tile tb-simed-tile--upload"
              previewContent={<span className="tb-simed-tile__folder"><Icon name="image" size={40} /></span>}
              name={u.name}
              meta={(
                <>
                  {`${u.pct} % · ${u.size}`}
                  <ProgressBar size="s" value={u.pct} hideHeader aria-label={`Загрузка ${u.name}`} />
                </>
              )}
            />
          ))}
          {images.map((m) => {
            const sel = p.selected === m.id;
            return (
              <FileTile
                key={m.id}
                className={`tb-simed-tile${sel ? " is-selected" : ""}${p.renaming === m.id ? " is-renaming" : ""}`}
                role="option"
                aria-selected={sel}
                title="Двойной клик или пробел — просмотр"
                draggable={p.renaming !== m.id}
                onDragStart={(e) => { startMediaDrag(e, m.id); p.onSelect(m.id); }}
                previewContent={<img src={p.mediaUrl(m.file)} alt="" draggable={false} />}
                name={p.renaming === m.id ? undefined : m.title}
                meta={p.renaming === m.id
                  ? <CommitInput value={m.title} label="Имя" inPlace onCommit={(v) => p.onRename(m.id, v)} onDone={p.onRenameEnd} />
                  : `${m.w} × ${m.h} · сцен ${mediaUses(s, m.id).length}`}
                onClick={() => { p.onSelect(m.id); area.current?.focus(); }}
                onDoubleClick={() => p.onPreview(m.id)}
                onContextMenu={(e) => { e.preventDefault(); p.onSelect(m.id); p.onMenu(m.id, { x: e.clientX, y: e.clientY }); }}
              />
            );
          })}
        </div>
        {dropOver && (
          <div className="tb-simed-dropzone" aria-hidden="true">
            <span className="tb-simed-dropzone__label"><Icon name="upload" size={20} />{`Отпустите — загрузить в «${title}»`}</span>
          </div>
        )}
      </div>
      {sizeAt && (
        <PopupMenu
          label="Размер превью"
          entries={sizeMenu(p.size)}
          at={sizeAt}
          onCommand={(_c, arg) => { if (arg) p.onSize(arg as TileSize); }}
          onClose={() => setSizeAt(null)}
        />
      )}
    </>
  );
}
