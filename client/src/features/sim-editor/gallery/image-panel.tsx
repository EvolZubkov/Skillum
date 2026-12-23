/**
 * @module features/sim-editor/gallery/image-panel
 * @description The right panel of a selected image (card 12.3): its folder and name in the heading with «Просмотр
 * (пробел)» and «…», the size, weight and format of the file, «Имя» (a name taken in the folder or with forbidden
 * characters is a message under the field), «Папка», the scenes that use it — each a button that opens the scene —,
 * «Вырезать фрагмент» (card 12.13), «Заменить файл» and «Удалить», disabled while scenes use the image
 * (decision Э3-16). The picture itself is not repeated: the tile and the preview show it. A tile of a panorama (step 10,
 * card 18.9) names the element it belongs to with «Открыть элемент»; it is not cut, replaced or deleted alone.
 */
import { useEffect, useState } from "react";
import { Button, FormField, IconButton, Select, Text } from "@skillum/ui-kit";
import type { MediaItem, Scenario } from "@shared/sim/contract";
import { CommitInput } from "../inspector/fields";
import { sizeLabel } from "../start/batch";
import { Icon } from "../window/icons";
import { plural } from "../window/save-status";
import { folderLabel, folderOf, mediaUses, TILE_TIP, tileUses } from "./media-model";
import { usedTip } from "./menus";

/** What the image panel does. */
export interface ImageActions {
  mediaUrl: (file: string) => string;
  preview: (media: string) => void;
  /** Applies a new name; a string is the message under the field. */
  rename: (media: string, title: string) => string | null;
  move: (media: string, folder: string | undefined) => void;
  replace: (media: string) => void;
  /** «Вырезать фрагмент» (card 12.13). */
  fragment: (media: string) => void;
  remove: (media: string) => void;
  /** Opens a scene that uses the image. */
  goScene: (device: string, scene: string) => void;
  /** «…» of the heading. */
  menu: (media: string, at: { x: number; y: number }) => void;
  /** «Открыть элемент» of a tile of a panorama (card 18.9). */
  goElement?: (device: string, scene: string, element: string) => void;
}

/** The weight and format of a stored file, read from the server once. */
interface FileFacts {
  size: string;
  format: string;
}

/**
 * The weight and format of a file, by a `HEAD` request: the document keeps neither.
 *
 * @param url - The address of the file.
 * @returns The facts, or `null` until known or when the server does not tell.
 */
function useFileFacts(url: string): FileFacts | null {
  const [facts, setFacts] = useState<FileFacts | null>(null);
  useEffect(() => {
    let live = true;
    setFacts(null);
    fetch(url, { method: "HEAD", credentials: "include" }).then((r) => {
      const len = Number(r.headers.get("content-length"));
      const type = r.headers.get("content-type") ?? "";
      const format = /png/i.test(type) ? "PNG" : /jpe?g/i.test(type) ? "JPEG" : /webp/i.test(type) ? "WebP" : "";
      if (live && r.ok && len > 0) setFacts({ size: sizeLabel(len), format });
    }, () => { /* the line keeps the size in pixels alone */ });
    return () => { live = false; };
  }, [url]);
  return facts;
}

/**
 * The heading path of an image: «Изображения › Экраны».
 *
 * @param s - The scenario.
 * @param m - The image.
 * @returns The path.
 */
export function imageParent(s: Scenario, m: MediaItem): string {
  const f = folderOf(s, m.folder);
  return f ? `Изображения › ${f.title}` : "Изображения";
}

/** Props of {@link ImagePanel}. */
export interface ImagePanelProps {
  scenario: Scenario;
  media: MediaItem;
  actions: ImageActions;
}

/** The properties of an image. */
export function ImagePanel({ scenario: s, media: m, actions: a }: ImagePanelProps) {
  const facts = useFileFacts(a.mediaUrl(m.file));
  const uses = mediaUses(s, m.id);
  const folders = [{ value: "", label: "Без папки" }, ...(s.mediaFolders ?? []).map((f) => ({ value: f.id, label: folderLabel(s, f.id) }))];
  const line = [`${m.w} × ${m.h}`, facts?.size, facts?.format].filter(Boolean).join(" · ");
  const usedWord = plural(uses.length, ["сцена", "сцены", "сцен"]);
  const tiles = tileUses(s, m.id);
  const tileOff = tiles.length > 0;
  return (
    <div className="ou-formgroup ou-formgroup--one">
      <div className="ou-stack ou-stack--gap-1">
        <Text variant="caption" tone="muted">{imageParent(s, m)}</Text>
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
          <h2 className="ou-text ou-text--heading-s">{m.title}</h2>
          <span className="ou-grow" />
          <IconButton icon={<Icon name="maximize" size={14} />} aria-label="Просмотр (пробел)" title="Просмотр (пробел)" size="s" onClick={() => a.preview(m.id)} />
          <IconButton
            icon={<Icon name="ellipsis" size={14} />}
            aria-label="Действия"
            title="Действия"
            size="s"
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); a.menu(m.id, { x: r.right - 220, y: r.bottom + 4 }); }}
          />
        </div>
      </div>
      <Text variant="body-s" tone="muted">{line}</Text>
      <FormField label="Имя">
        <CommitInput value={m.title} label="Имя" onCommit={(v) => a.rename(m.id, v)} />
      </FormField>
      <FormField label="Папка">
        <Select size="s" fullWidth aria-label="Папка" value={m.folder ?? ""} options={folders} onChange={(v) => a.move(m.id, v || undefined)} />
      </FormField>
      <FormField label={`Используется: ${usedWord}`}>
        <div className="ou-stack ou-stack--gap-1 ou-stack--ai-start">
          {uses.map((u) => (
            <Button key={`${u.device}/${u.scene}`} variant="ghost" size="s" leadingIcon={<Icon name="square-mouse-pointer" />} onClick={() => a.goScene(u.device, u.scene)}>
              {u.title}
            </Button>
          ))}
        </div>
      </FormField>
      {tileOff && (
        <FormField label="Часть панорамы" hint="Плитки не вырезают и не заменяют по одной: панорама меняется целиком — «Заменить панораму» или «Собрать панораму…» в свойствах элемента">
          <div className="ou-stack ou-stack--gap-1 ou-stack--ai-start">
            {tiles.map((t) => (
              <div key={`${t.device}/${t.scene}/${t.element}`} className="ou-stack ou-stack--gap-1 ou-stack--ai-start">
                <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
                  <Icon name="arrow-down-up" size={14} />
                  <Text variant="body-s">{`Плитка ${t.index + 1} из ${t.count} элемента «${t.element}», сцена «${t.title}»`}</Text>
                </div>
                <Button variant="ghost" size="s" leadingIcon={<Icon name="arrow-right" />} disabled={!a.goElement} onClick={() => a.goElement?.(t.device, t.scene, t.element)}>
                  Открыть элемент
                </Button>
              </div>
            ))}
          </div>
        </FormField>
      )}
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
        <Button variant="secondary" size="s" leadingIcon={<Icon name="crop" />} disabled={tileOff} title={tileOff ? TILE_TIP : undefined} onClick={() => a.fragment(m.id)}>Вырезать фрагмент</Button>
        <Button variant="ghost" size="s" leadingIcon={<Icon name="replace" />} disabled={tileOff} title={tileOff ? TILE_TIP : undefined} onClick={() => a.replace(m.id)}>Заменить файл</Button>
      </div>
      <div className="ou-stack ou-stack--row ou-stack--ai-center">
        <Button
          variant="ghost"
          size="s"
          leadingIcon={<Icon name="trash-2" />}
          disabled={uses.length > 0}
          title={tileOff ? TILE_TIP : uses.length > 0 ? usedTip(uses.length) : undefined}
          onClick={() => a.remove(m.id)}
        >
          Удалить
        </Button>
      </div>
    </div>
  );
}
