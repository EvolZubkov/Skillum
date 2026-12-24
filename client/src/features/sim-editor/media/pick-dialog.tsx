/**
 * @module features/sim-editor/media/pick-dialog
 * @description The window that picks an image of the gallery (card 12.18 «Заменить скриншот из галереи»): the folder
 * tree on the left, the images of the chosen folder as rows with a thumbnail on the right, the image now on the place
 * marked «Сейчас на сцене» and not selectable, under the list what happens with the selected one — the size matches
 * and it replaces at once, or the way to fit it is chosen next. Arrows walk the rows, Enter or a double click picks,
 * Esc cancels. The window only picks: no upload and no renaming in it. The same window picks an image for a new
 * element of «Вставка › Элемент › Из галереи…» (card 4.18), where the line under the list says where the image goes.
 */
import { useEffect, useRef, useState } from "react";
import { Button, FileTile, ModalDialog, Text } from "@skillum/ui-kit";
import type { Scenario } from "@shared/sim/contract";
import { FolderTree, folderOfRow, ROOT } from "../gallery/folder-tree";
import { imagesIn } from "../gallery/media-model";
import { Icon } from "../window/icons";
import { sameSize, type Size } from "./replace";

/** Props of {@link PickDialog}. */
export interface PickDialogProps {
  scenario: Scenario;
  title: string;
  description: string;
  /** The image now on the place: it cannot be picked. */
  current?: string;
  /** The size of the place, for the line under the list; absent — no such line. */
  place?: Size;
  /** What the place is called in that line: «сценой», «элементом». */
  placeWord?: string;
  /** The label of the main button. */
  action: string;
  /** The icon of the action button: «replace» by default. */
  actionIcon?: string;
  /** A new element: where it goes, «в точке клика»; the line under the list then speaks of that, not of the size. */
  insertWhere?: string;
  mediaUrl: (file: string) => string;
  onPick: (media: string) => void;
  onClose: () => void;
}

/**
 * The image a folder opens with: the one after the image now on the place, else the first other one.
 *
 * @param ids - The images of the folder.
 * @param current - The image now on the place.
 * @returns The image id, or `null` for a folder without another image.
 */
export function firstPick(ids: readonly string[], current: string | undefined): string | null {
  const at = current ? ids.indexOf(current) : -1;
  const rest = at < 0 ? ids : [...ids.slice(at + 1), ...ids.slice(0, at)];
  return rest[0] ?? null;
}

/** The window that picks an image of the gallery. */
export function PickDialog(p: PickDialogProps) {
  const s = p.scenario;
  const cur = p.current ? s.media.find((m) => m.id === p.current) : undefined;
  const [row, setRow] = useState<string>(cur?.folder ?? ROOT);
  const items = imagesIn(s, folderOfRow(row));
  // The window opens on the folder of the image now on the place, with the image after it picked (card 12.18).
  const [sel, setSel] = useState<string | null>(() => firstPick(items.map((m) => m.id), p.current));
  const list = useRef<HTMLDivElement>(null);
  const picked = sel ? s.media.find((m) => m.id === sel) : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); p.onClose(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [p]);

  // The arrows and Enter work at once: the list takes the focus when the window opens.
  useEffect(() => { const t = setTimeout(() => list.current?.focus(), 0); return () => clearTimeout(t); }, []);

  const pick = (id = sel) => { if (id && id !== p.current) p.onPick(id); };
  const onKey = (e: React.KeyboardEvent) => {
    const ids = items.map((m) => m.id).filter((id) => id !== p.current);
    if (!ids.length) return;
    if (["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(e.key)) {
      e.preventDefault();
      const at = sel ? ids.indexOf(sel) : -1;
      const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
      setSel(ids[Math.max(0, Math.min(ids.length - 1, at < 0 ? 0 : at + step))]);
    }
    if (e.key === "Enter") { e.preventDefault(); pick(); }
  };

  let note = "";
  if (picked && p.insertWhere) note = `«${picked.title}» — ${picked.w} × ${picked.h}: встанет на сцену ${p.insertWhere}, в своём размере`;
  else if (picked && p.place) {
    note = sameSize(p.place, picked)
      ? `«${picked.title}» — ${picked.w} × ${picked.h}, размер совпадает со ${p.placeWord ?? "сценой"}: скриншот заменится сразу`
      : `«${picked.title}» — ${picked.w} × ${picked.h}, размер не совпадает со ${p.placeWord ?? "сценой"}: дальше — выбор, как вписать`;
  }

  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="l"
      title={p.title}
      description={p.description}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="primary" leadingIcon={<Icon name={p.actionIcon ?? "replace"} />} disabled={!picked} onClick={() => pick()}>{p.action}</Button>
        </>
      )}
    >
      <div className="ou-lgrid ou-lgrid--cols-3 ou-lgrid--gap-3">
        <div className="ou-card ou-card--outlined ou-card--sm">
          <div className="ou-card__body">
            <FolderTree scenario={s} selected={row} onSelect={(r) => { setRow(r); setSel(firstPick(imagesIn(s, folderOfRow(r)).map((m) => m.id), p.current)); }} />
          </div>
        </div>
        <div style={{ gridColumn: "span 2" }} className="ou-stack ou-stack--gap-3">
          <div ref={list} tabIndex={0} role="listbox" aria-label="Изображения папки" onKeyDown={onKey} style={{ outline: "none" }}>
            {items.length ? (
              <div className="tb-simed-tiles tb-simed-tiles--s">
                {items.map((m) => {
                  const now = m.id === p.current;
                  return (
                    <FileTile
                      key={m.id}
                      className={`tb-simed-tile${sel === m.id ? " is-selected" : ""}`}
                      role="option"
                      aria-selected={sel === m.id}
                      aria-disabled={now || undefined}
                      style={now ? { opacity: 0.6 } : undefined}
                      title={now ? "Этот скриншот уже на сцене" : `Двойной клик — ${p.insertWhere ? "вставить" : "заменить"}`}
                      previewContent={<img src={p.mediaUrl(m.file)} alt="" draggable={false} />}
                      name={m.title}
                      meta={now ? "Сейчас на сцене" : `${m.w} × ${m.h}`}
                      onClick={() => { if (!now) { setSel(m.id); list.current?.focus(); } }}
                      onDoubleClick={() => pick(m.id)}
                    />
                  );
                })}
              </div>
            ) : (
              <Text variant="body-s" tone="muted">В этой папке нет изображений</Text>
            )}
          </div>
          {note && <Text variant="body-s" tone="muted">{note}</Text>}
        </div>
      </div>
    </ModalDialog>
  );
}
