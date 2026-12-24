/**
 * @module features/sim-editor/inspector/look-panel
 * @description The look of the information system (plan Э4, task 7). The node «Вид информационной системы» (card
 * 8.7): the text of a field, its frame and background, the selection of a row and a menu item, the shadow of elements,
 * and the embedded fonts (card 8.9, decisions Э4-10, Э4-23). The player's focus ring stays in the file but is not shown
 * until step Р2 (Р-8). A field place (cards 8.10 –
 * 8.12, decision Э4-8): «Текст в поле» and «Рамка и фон» show the scenario's values with «как в сценарии»; a value of
 * the place's own gets «Вернуть как в сценарии». Every colour has the pipette (card 8.8).
 */
import { Accordion, AccordionItem, Button, FileItem, FileUploader, FormField, Input, Select, Switch, Text } from "@skillum/ui-kit";
import { useEffect, useRef, useState } from "react";
import type { FieldPlacement, FontDef, FrameState, Scenario, TextStyle } from "@shared/sim/contract";
import { DEFAULT_FRAME, DEFAULT_PLACEHOLDER_COLOR, DEFAULT_SELECTION, DEFAULT_SHADOW, DEFAULT_TEXT, placeFrame, placeholderColor, placeTextStyle } from "@shared/sim/field-look";
import { MAX_FONTS_BYTES } from "@shared/sim/limits";
import { addFonts, familyUsed, removeFont, setFont, setLook, setPlaceLook, type LookPatch, type PlaceLookPatch } from "../document/look";
import { sizeLabel } from "../start/batch";
import { FONT_ACCEPT, FONT_FORMATS, storeMedia, UploadReport } from "../start/start-view";
import { Icon } from "../window/icons";
import { plural } from "../window/save-status";
import { uploadFonts, useFontUpload, type StoredFont } from "./font-upload";
import { ColorField, FaceAlign, FontSelect, OptNumberField, PLAYER_FONT, type Pipette } from "./look-fields";
import type { ApplyEdit } from "./object-panels";

/** What the library says of a stored file. */
export interface FileFacts {
  size: number;
  type: string;
  name: string;
}

/**
 * The size, type and name of stored files, asked of the library once per address.
 *
 * @param files - The addresses.
 * @returns The facts by address; a file not yet answered is absent.
 */
export function useFileFacts(files: readonly string[]): Map<string, FileFacts> {
  const [facts, setFacts] = useState<Map<string, FileFacts>>(new Map());
  const key = files.join("\n");
  useEffect(() => {
    let alive = true;
    const missing = files.filter((f) => !facts.has(f));
    if (!missing.length) return;
    void Promise.all(missing.map(async (f) => {
      try {
        const r = await fetch(f, { method: "HEAD", credentials: "include" });
        if (!r.ok) return null;
        const disposition = r.headers.get("Content-Disposition") ?? "";
        const name = /filename\*=UTF-8''([^;]+)/.exec(disposition)?.[1];
        return [f, { size: Number(r.headers.get("Content-Length") ?? 0), type: r.headers.get("Content-Type") ?? "", name: name ? decodeURIComponent(name) : "" }] as const;
      } catch {
        return null;
      }
    })).then((rows) => {
      if (!alive) return;
      setFacts((p) => {
        const next = new Map(p);
        for (const r of rows) if (r) next.set(r[0], r[1]);
        return next;
      });
    });
    return () => { alive = false; };
    // The addresses are the dependency; the map only says what is known already.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return facts;
}

/**
 * The face of a font as a row of «Шрифты» names it.
 *
 * @param f - The font.
 * @returns «обычный», «полужирный курсив».
 */
export function faceText(f: Pick<FontDef, "weight" | "style">): string {
  const weight = f.weight === 700 ? "полужирный" : "обычный";
  return f.style === "italic" ? (f.weight === 700 ? "полужирный курсив" : "курсив") : weight;
}

/** The faces a row of «Шрифты» offers. */
const FACES = [
  { value: "400|normal", label: "обычный" },
  { value: "700|normal", label: "полужирный" },
  { value: "400|italic", label: "курсив" },
  { value: "700|italic", label: "полужирный курсив" },
];

/**
 * The format of a font by its media type: «WOFF2».
 *
 * @param type - The media type.
 * @returns The format, or an empty string.
 */
const formatOf = (type: string) => /font\/(\w+)/.exec(type)?.[1]?.toUpperCase() ?? "";

/**
 * A change of the face of the scenario's text: the defaults (regular, upright, to the left) are not written.
 *
 * @param x - The changed values.
 * @returns The patch.
 */
export function lookFace(x: Partial<Pick<TextStyle, "bold" | "italic" | "align">>): NonNullable<LookPatch["text"]> {
  const out: NonNullable<LookPatch["text"]> = {};
  if ("bold" in x) out.bold = x.bold || undefined;
  if ("italic" in x) out.italic = x.italic || undefined;
  if ("align" in x) out.align = x.align === "left" ? undefined : x.align;
  return out;
}

/** Props of {@link LookPanel}. */
export interface LookPanelProps {
  scenario: Scenario;
  apply: ApplyEdit;
  pipette: Pipette;
  /** Open with «Шрифты» alone: the panel was reached from a font problem (decision Э4-12). */
  fonts?: boolean;
}

/**
 * «Вид информационной системы» (cards 8.7, 8.9).
 *
 * @param p - The scenario, what applies a change and the pipette.
 * @returns The sections.
 */
export function LookPanel(p: LookPanelProps) {
  const { scenario: s, apply, pipette } = p;
  const look = s.look ?? {};
  const text: TextStyle = { ...DEFAULT_TEXT, ...look.text };
  const normal: FrameState = { ...DEFAULT_FRAME.normal, ...look.frame?.normal };
  const focus: FrameState = { ...DEFAULT_FRAME.focus, ...look.frame?.focus };
  const sel = { ...DEFAULT_SELECTION, ...look.selection };
  const shadow = { ...DEFAULT_SHADOW, ...look.shadow };
  const set = (label: string, patch: LookPatch) => apply(label, (d) => setLook(d, patch));
  const color = (label: string, key: string, value: string, patch: (c: string) => LookPatch, ariaLabel?: string) => (
    <ColorField label={label} ariaLabel={ariaLabel} value={value} pipetteKey={`look:${key}`} pipette={pipette} onChange={(c) => set("Изменить вид системы", patch(c))} />
  );
  const fonts = s.fonts ?? [];
  const families = new Set(fonts.map((f) => f.family)).size;
  return (
    <Accordion variant="plain" type="multiple" defaultValue={p.fonts ? ["fonts"] : ["text", "frame"]}>
      <AccordionItem value="text" title="Текст поля">
        <div className="tb-simed-stack">
          <div className="tb-simed-pair">
            <FormField label="Шрифт">
              <FontSelect scenario={s} label="Шрифт" value={look.text?.font} placeholder={PLAYER_FONT} onChange={(font) => set("Изменить шрифт", { text: { font } })} />
            </FormField>
            <OptNumberField label="Размер, px" ariaLabel="Размер" value={look.text?.size} placeholder="по высоте поля" min={6} max={200} onCommit={(size) => set("Изменить размер текста", { text: { size } })} />
          </div>
          <FormField label="Запасной шрифт">
            <FontSelect scenario={s} label="Запасной шрифт" systemOnly value={look.text?.fallbackFont} placeholder="Segoe UI · как в плеере" onChange={(fallbackFont) => set("Изменить запасной шрифт", { text: { fallbackFont } })} />
          </FormField>
          <FaceAlign style={text} onChange={(x) => set("Изменить начертание", { text: lookFace(x) })} />
          <div className="tb-simed-pair">
            {color("Цвет текста", "text", text.color ?? DEFAULT_TEXT.color!, (c) => ({ text: { color: c } }))}
            <OptNumberField label="Отступ слева, px" ariaLabel="Отступ слева" value={look.text?.indent ?? DEFAULT_TEXT.indent} min={0} max={200} onCommit={(indent) => set("Изменить отступ", { text: { indent } })} />
          </div>
          {/* Card 8.22 (decision 144): the colour of «Текст в пустом поле» of every field. */}
          {color("Цвет текста в пустом поле", "placeholder", look.text?.placeholderColor ?? DEFAULT_PLACEHOLDER_COLOR, (c) => ({ text: { placeholderColor: c } }))}
        </div>
      </AccordionItem>
      <AccordionItem value="frame" title="Рамка и фон поля">
        <div className="tb-simed-stack">
          <div className="tb-simed-pair">
            {color("Рамка", "border", normal.borderColor!, (c) => ({ frame: { normal: { borderColor: c } } }))}
            {color("Фон", "background", normal.background!, (c) => ({ frame: { normal: { background: c } } }))}
          </div>
          <div className="tb-simed-pair">
            {color("Рамка в фокусе", "focusBorder", focus.borderColor!, (c) => ({ frame: { focus: { borderColor: c } } }))}
            {color("Фон в фокусе", "focusBackground", focus.background!, (c) => ({ frame: { focus: { background: c } } }))}
          </div>
          <OptNumberField
            label="Толщина рамки, px"
            ariaLabel="Толщина рамки"
            value={look.frame?.normal?.borderWidth ?? DEFAULT_FRAME.normal.borderWidth}
            min={0}
            max={20}
            onCommit={(w) => set("Изменить толщину рамки", { frame: { normal: { borderWidth: w }, focus: { borderWidth: w } } })}
          />
          {color("Курсор ввода", "caret", look.caret ?? text.color ?? DEFAULT_TEXT.color!, (c) => ({ caret: c }))}
        </div>
      </AccordionItem>
      <AccordionItem value="selection" title="Выделение строки и пункта меню">
        <div className="tb-simed-pair">
          {color("Заливка", "selBackground", sel.background, (c) => ({ selection: { background: c } }))}
          {color("Текст", "selColor", sel.color, (c) => ({ selection: { color: c } }))}
        </div>
      </AccordionItem>
      <AccordionItem value="shadow" title="Тень элементов">
        <div className="tb-simed-stack">
          {color("Цвет", "shadow", shadow.color, (c) => ({ shadow: { color: c } }), "Цвет тени")}
          <div className="tb-simed-pair">
            <OptNumberField label="Непрозрачность, %" ariaLabel="Непрозрачность тени" value={Math.round(shadow.opacity * 100)} min={0} max={100} onCommit={(n) => set("Изменить тень", { shadow: { opacity: n === undefined ? undefined : n / 100 } })} />
            <OptNumberField label="Смещение по X, px" ariaLabel="Смещение тени по X" value={shadow.dx} min={-100} max={100} onCommit={(dx) => set("Изменить тень", { shadow: { dx } })} />
          </div>
          <div className="tb-simed-pair">
            <OptNumberField label="Смещение по Y, px" ariaLabel="Смещение тени по Y" value={shadow.dy} min={-100} max={100} onCommit={(dy) => set("Изменить тень", { shadow: { dy } })} />
            <OptNumberField label="Размытие, px" ariaLabel="Размытие тени" value={shadow.blur} min={0} max={200} onCommit={(blur) => set("Изменить тень", { shadow: { blur } })} />
          </div>
          <Text variant="caption" tone="muted">Тень отбрасывают элементы с включённой «Тенью» — окна и меню поверх скриншота</Text>
        </div>
      </AccordionItem>
      <AccordionItem
        value="fonts"
        title="Шрифты"
        subtitle={fonts.length ? `${plural(families, ["семейство", "семейства", "семейств"])} · ${plural(fonts.length, ["начертание", "начертания", "начертаний"])}` : "нет"}
      >
        <FontsSection scenario={s} apply={apply} />
      </AccordionItem>
    </Accordion>
  );
}

/**
 * «Шрифты» (card 8.9): the rows of the fonts with «Заменить файл» and «Удалить шрифт», the family and the face of a row
 * (decision Э4-23), the upload report and the drop area.
 *
 * @param p - The scenario and what applies a change.
 * @returns The section.
 */
function FontsSection({ scenario: s, apply }: { scenario: Scenario; apply: ApplyEdit }) {
  const fonts = s.fonts ?? [];
  const facts = useFileFacts(fonts.map((f) => f.file));
  const taken = fonts.reduce((n, f) => n + (facts.get(f.file)?.size ?? 0), 0);
  const upload = useFontUpload(
    (stored: StoredFont[]) => apply(stored.length > 1 ? "Загрузить шрифты" : "Загрузить шрифт", (d) => addFonts(d, stored)),
    taken,
  );
  const replaceRef = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="tb-simed-stack">
      {upload.report && <UploadReport upload={upload} of="fonts" />}
      {fonts.length > 0 && (
        <div className="ou-stack ou-stack--gap-2">
          {fonts.map((f) => {
            const fact = facts.get(f.file);
            const used = familyUsed(s, f.family);
            return (
              <div key={f.id} className="ou-stack ou-stack--gap-2">
                <FileItem
                  name={`${f.family} — ${faceText(f)}`}
                  title={fact?.name || undefined}
                  thumb={<Icon name="type" size={16} />}
                  meta={(
                    <>
                      {[formatOf(fact?.type ?? ""), fact ? sizeLabel(fact.size) : ""].filter(Boolean).join(" · ")}
                      {fact ? " · " : ""}
                      {used ? "текст полей" : <span className="ou-text ou-text--tone-warning">не используется</span>}
                    </>
                  )}
                  actions={[
                    { icon: <Icon name="pencil" size={14} />, ariaLabel: "Семейство и начертание", pressed: editing === f.id, onClick: () => setEditing(editing === f.id ? null : f.id) },
                    { icon: <Icon name="refresh-cw" size={14} />, ariaLabel: "Заменить файл", onClick: () => { setReplacing(f.id); replaceRef.current?.click(); } },
                    { icon: <Icon name="trash-2" size={14} />, ariaLabel: "Удалить шрифт", danger: true, onClick: () => apply("Удалить шрифт", (d) => removeFont(d, f.id)) },
                  ]}
                />
                {editing === f.id && <FontFaceFields font={f} apply={apply} />}
              </div>
            );
          })}
        </div>
      )}
      <FormField hint="Встраивайте шрифт, только если его лицензия разрешает передавать его участникам">
        <FileUploader
          accept={FONT_ACCEPT}
          multiple
          aria-label="Загрузить шрифты"
          title="Перетащите файлы шрифтов или выберите"
          description={`${FONT_FORMATS} · занято ${taken ? sizeLabel(taken) : "0 КБ"} из ${sizeLabel(MAX_FONTS_BYTES)}`}
          onFiles={(files) => void upload.load(files)}
        />
      </FormField>
      <input
        ref={replaceRef}
        type="file"
        hidden
        accept={FONT_ACCEPT}
        aria-label="Заменить файл"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          const id = replacing;
          setReplacing(null);
          const was = fonts.find((x) => x.id === id);
          if (!file || !was) return;
          const r = await uploadFonts([file], taken - (facts.get(was.file)?.size ?? 0), { store: (x) => storeMedia(x) });
          if (r.fonts[0]) apply("Заменить файл шрифта", (d) => setFont(d, was.id, { file: r.fonts[0].file }));
        }}
      />
    </div>
  );
}

/**
 * The family and the face of a font row (decision Э4-23): named by the file on upload, corrected here.
 *
 * @param p - The font and what applies a change.
 * @returns The fields.
 */
function FontFaceFields({ font, apply }: { font: FontDef; apply: ApplyEdit }) {
  const [family, setFamily] = useState(font.family);
  useEffect(() => setFamily(font.family), [font.family]);
  const commit = () => {
    const t = family.trim();
    if (!t) { setFamily(font.family); return; }
    apply("Изменить семейство шрифта", (d) => setFont(d, font.id, { family: t }));
  };
  return (
    <div className="tb-simed-pair">
      <FormField label="Семейство">
        <Input
          size="s"
          fullWidth
          aria-label="Семейство"
          value={family}
          onChange={(e) => setFamily(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
        />
      </FormField>
      <FormField label="Начертание">
        <Select
          size="s"
          fullWidth
          aria-label="Начертание"
          value={`${font.weight ?? 400}|${font.style ?? "normal"}`}
          options={FACES}
          onChange={(v) => {
            const [w, st] = v.split("|");
            apply("Изменить начертание шрифта", (d) => setFont(d, font.id, { weight: Number(w) as 400 | 700, style: st as "normal" | "italic" }));
          }}
        />
      </FormField>
    </div>
  );
}

/** Props of the sections of a field place. */
export interface PlaceLookProps {
  scenario: Scenario;
  device: string;
  scene: string;
  place: FieldPlacement;
  apply: ApplyEdit;
  pipette: Pipette;
  /** The place is the closed field of a list (decision 144): its frame is turned on, its button band is the height. */
  list?: boolean;
  /** The field shows «Текст в пустом поле»: a text field or a list. */
  empty?: boolean;
  /** «Взять вид со скриншота» (cards 5.13, 5.14). */
  onSample?: () => void;
}

/**
 * «Текст в поле» of a field place (cards 8.10, 8.11): the scenario's values «как в сценарии», the place's own with
 * «Вернуть как в сценарии». The fallback font is the scenario's only (decision 53).
 *
 * @param p - The place and what applies a change.
 * @returns The fields.
 */
export function PlaceTextFields(p: PlaceLookProps) {
  const { scenario: s, place } = p;
  const base: TextStyle = { ...DEFAULT_TEXT, ...s.look?.text };
  const own = place.style ?? {};
  const eff = placeTextStyle(s.look, place);
  const set = (label: string, style: PlaceLookPatch["style"]) => p.apply(label, (d) => setPlaceLook(d, p.device, p.scene, place.field, { style }));
  const reset = (keys: (keyof TextStyle)[]) => () => set("Вернуть как в сценарии", Object.fromEntries(keys.map((k) => [k, undefined])));
  return (
    <div className="tb-simed-stack">
      <FormField label="Шрифт">
        <FontSelect scenario={s} label="Шрифт" value={own.font} inherited={base.font ?? PLAYER_FONT} onChange={(font) => set("Изменить шрифт поля", { font })} />
      </FormField>
      <OptNumberField
        label="Размер, px"
        ariaLabel="Размер"
        value={own.size}
        placeholder={base.size !== undefined ? `${base.size} · как в сценарии` : "по высоте поля"}
        min={6}
        max={200}
        onCommit={(size) => set("Изменить размер текста поля", { size })}
      />
      <FaceAlign
        style={eff}
        onChange={(x) => set("Изменить начертание поля", x)}
        onReset={own.bold !== undefined || own.italic !== undefined || own.align !== undefined ? reset(["bold", "italic", "align"]) : undefined}
      />
      <ColorField
        label="Цвет текста"
        value={eff.color ?? DEFAULT_TEXT.color!}
        pipetteKey={`place:${place.field}:text`}
        pipette={p.pipette}
        onChange={(color) => set("Изменить цвет текста поля", { color })}
        onReset={own.color !== undefined ? reset(["color"]) : undefined}
      />
      {p.empty && (
        <ColorField
          label="Цвет текста в пустом поле"
          value={placeholderColor(eff)}
          pipetteKey={`place:${place.field}:placeholder`}
          pipette={p.pipette}
          onChange={(placeholderColor) => set("Изменить цвет текста в пустом поле", { placeholderColor })}
          onReset={own.placeholderColor !== undefined ? reset(["placeholderColor"]) : undefined}
        />
      )}
      <OptNumberField
        label="Отступ слева, px"
        ariaLabel="Отступ слева"
        value={eff.indent}
        min={0}
        max={200}
        onCommit={(indent) => set("Изменить отступ поля", { indent })}
        onReset={own.indent !== undefined ? reset(["indent"]) : undefined}
      />
    </div>
  );
}

/**
 * «Рамка и фон» of a field place (cards 8.12, 5.13, 5.14): the colours may be transparent; a list turns them on with
 * «Закрывать скриншот под полем»; «Кнопка справа, px» — the band the background leaves to the screenshot; «Взять вид
 * со скриншота».
 *
 * @param p - The place and what applies a change.
 * @returns The fields.
 */
export function PlaceFrameFields(p: PlaceLookProps) {
  const { scenario: s, place } = p;
  const normal = placeFrame(s.look, place, "normal");
  const focus = placeFrame(s.look, place, "focus");
  const baseWidth = s.look?.frame?.normal?.borderWidth ?? DEFAULT_FRAME.normal.borderWidth!;
  const set = (label: string, frame: PlaceLookPatch["frame"]) => p.apply(label, (d) => setPlaceLook(d, p.device, p.scene, place.field, { frame }));
  const color = (label: string, state: "normal" | "focus", key: "borderColor" | "background", value: string) => (
    <ColorField
      label={label}
      value={value}
      pipetteKey={`place:${place.field}:${state}:${key}`}
      pipette={p.pipette}
      onChange={(c) => set("Изменить вид поля", { [state]: { [key]: c } })}
      onReset={place.frame?.[state]?.[key] !== undefined ? () => set("Вернуть как в сценарии", { [state]: { [key]: undefined } }) : undefined}
      allowTransparent
    />
  );
  return (
    <div className="tb-simed-stack">
      {p.list && (
        <Switch
          size="s"
          label="Закрывать скриншот под полем"
          description="Фон и рамка рисуются поверх того, что написано в поле на скриншоте"
          checked={place.frame?.cover === true}
          onChange={(e) => set("Изменить «Закрывать скриншот под полем»", { cover: e.target.checked ? true : undefined })}
        />
      )}
      <div className="tb-simed-pair">
        {color("Рамка", "normal", "borderColor", normal.borderColor!)}
        {color("Фон", "normal", "background", normal.background!)}
      </div>
      <div className="tb-simed-pair">
        {color("Рамка в фокусе", "focus", "borderColor", focus.borderColor!)}
        {color("Фон в фокусе", "focus", "background", focus.background!)}
      </div>
      <OptNumberField
        label="Толщина рамки, px"
        ariaLabel="Толщина рамки"
        value={place.frame?.normal?.borderWidth}
        placeholder={`${baseWidth} · как в сценарии`}
        min={0}
        max={20}
        onCommit={(w) => set("Изменить толщину рамки поля", { normal: { borderWidth: w }, focus: { borderWidth: w } })}
      />
      <OptNumberField
        label="Кнопка справа, px"
        ariaLabel="Кнопка справа"
        value={place.frame?.trailing}
        placeholder={p.list ? `${place.h ?? 0} · по высоте поля` : "0"}
        min={0}
        max={place.w ?? 2000}
        onCommit={(trailing) => set("Изменить «Кнопка справа»", { trailing })}
        onReset={place.frame?.trailing !== undefined ? () => set("Вернуть как в сценарии", { trailing: undefined }) : undefined}
      />
      <Text variant="caption" tone="muted">
        {p.list ? "Фон не закрывает полосу у правого края: стрелка списка остаётся со скриншота" : "Полоса у правого края, которую фон не закрывает: кнопка поля остаётся со скриншота"}
      </Text>
      {p.onSample && (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Button variant="secondary" size="s" leadingIcon={<Icon name="scan-eye" />} onClick={p.onSample}>Взять вид со скриншота</Button>
        </div>
      )}
    </div>
  );
}
