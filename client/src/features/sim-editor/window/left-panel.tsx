/**
 * @module features/sim-editor/window/left-panel
 * @description The left panel of the editor window, two foldable parts as the side bar of VS Code
 * (decision 38; cards 3.1, 3.2): the scenario on top with the tabs «Структура» and «Реакции», the
 * images below. Folded, the scenario is one row «Сценарий · N сцен» and the images take the whole
 * height; the two parts are never folded at once. In stage Э2 the images part is a flat list of the
 * scenario's images with the number of scenes each (plan Э2, decision Э2-13); folders, upload and
 * linking come with the gallery (Э3), the «Реакции» tab with reactions (Э4).
 */
import type { ReactNode } from "react";
import { IconButton, Tabs, Text, Tree, type TreeNodeData } from "@skillum/ui-kit";
import type { Scenario } from "@shared/sim/contract";
import { Icon } from "./icons";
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
  /** Height of the open images part, as a CSS length. */
  imagesHeight?: string;
  onTogglePart: (part: "scenario" | "images") => void;
  onOpenGallery: () => void;
  /** Starts resizing the images part from the splitter. */
  onImagesSplitter?: (e: React.PointerEvent<HTMLDivElement>) => void;
}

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
      for (const media of new Set((sc.elements ?? []).map((e) => e.media))) out.set(media, (out.get(media) ?? 0) + 1);
    }
  }
  return out;
}

/** The left panel. */
export function LeftPanel(p: LeftPanelProps) {
  const sceneCount = p.scenario.variants.reduce((n, v) => n + v.scenes.length, 0);
  const uses = scenesPerImage(p.scenario);
  const images: TreeNodeData[] = p.scenario.media.length
    ? p.scenario.media.map((m) => ({ id: m.id, label: m.title, meta: `сцен ${uses.get(m.id) ?? 0}`, data: m }))
    : [{ id: "__none", label: <Text variant="body-s" tone="muted">Изображений пока нет</Text> }];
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
          value="structure"
          items={[{ id: "structure", label: "Структура" }, { id: "reactions", label: "Реакции", disabled: true }]}
        />
      </div>
      <div className="tb-simed-pane__body">{p.structure}</div>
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
              <IconButton icon={<Icon name="folder-plus" size={14} />} aria-label="Новая папка" title="Новая папка" size="xs" disabled />
              <IconButton icon={<Icon name="folder-sync" size={14} />} aria-label="Связать с папкой…" title="Связать с папкой…" size="xs" disabled />
            </>
          )}
          <IconButton icon={<Icon name="upload" size={14} />} aria-label="Загрузить изображения" title="Загрузить изображения" size="xs" disabled />
          <IconButton icon={<Icon name="layout-grid" size={14} />} aria-label="Открыть галерею (Alt+3)" title="Открыть галерею (Alt+3)" size="xs" onClick={p.onOpenGallery} />
        </div>
        {open && (
          <div className="tb-simed-pane__body">
            <Tree
              aria-label="Изображения"
              density="compact"
              guides
              nodes={images}
              renderRow={(node) => (
                <div className="ou-tree__row">
                  <button type="button" className="ou-tree__toggle" tabIndex={-1} aria-label="Развернуть"><Icon name="chevron-right" size={12} /></button>
                  {node.data ? <img className="tb-simed-thumb" src={p.mediaUrl((node.data as { file: string }).file)} alt="" /> : null}
                  <span className="ou-tree__label" title={typeof node.label === "string" ? node.label : undefined}>{node.label}</span>
                  {node.meta !== undefined && <span className="ou-tree__meta">{node.meta}</span>}
                </div>
              )}
            />
          </div>
        )}
      </section>
    </aside>
  );
}
