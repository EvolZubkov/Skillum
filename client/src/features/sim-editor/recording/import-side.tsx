/**
 * @module features/sim-editor/recording/import-side
 * @description The properties of the import window, plan of the recording import, stage И2, tasks Р14 and Р15 (cards
 * 19.6, 19.19–19.23, 19.31, 19.35, 19.41):
 *
 * - **One row.** The head of the frame; «Роль» — the select with what each role gives, at a return the role of its
 *   first visit; the name of a scene or an element; «Сцена» of a candidate or a fragment, picked by its image. Under
 *   them, for a scene, two parts: «Посещения» — every visit, the selected one with its events — and «В сцене» — the
 *   frame used in the scene, what tells the selected frame from it, «Использовать в сцене» and «Вырезать элемент». An
 *   element visited several times has «Посещения» alone; any other row — «События».
 * - **Several rows** (card 19.41): what is selected and «Выше», «Ниже»; role, name and scene stay a property of one
 *   row.
 * - **On the frame** (task Р16, cards 19.13, 19.15–19.18, 19.32): the draft zone, the place of a draft field, a zone
 *   or a place the author drew — its frame in numbers and the way back to the found one, what the recording says of it,
 *   «Границы верны» / «Место верно» or «Удалить». Of a row: «Как пришёл» of a visit that came by itself or after a
 *   pause, «Финал» with the way back to the rule, «Сделать финалом» under the events of a visit (cards 19.33–19.37).
 * - **A fragment** (stage И3, task Р21, cards 19.24, 19.29, 19.43): «Рамка фрагмента» right under the role — its
 *   numbers, where it was found and «Вернуть найденную рамку»; «Сравнить со сценой» under the scene.
 */
import type { ReactNode } from "react";
import { Button, IconButton, Select, Tag, Text } from "@skillum/ui-kit";
import { CommitInput, FrameFields } from "../inspector/fields";
import { Icon } from "../window/icons";
import type { Rect } from "./compare";
import type { ObjectView } from "./import-places";
import type {
  EventLine,
  FinalView,
  NameField,
  RoleKind,
  RoleSelect,
  RowHead,
  SceneBlock,
  SceneOption,
  SceneValue,
  VisitLine,
} from "./import-rows";

/** A field of the properties with its label and the line under it, as the inspector lays them out. */
export function Field(p: { label: string; desc?: string | null; msg?: string | null; children: ReactNode }) {
  return (
    <div className="ou-formfield">
      <span className="ou-formfield__lbl">{p.label}</span>
      {p.children}
      {p.desc && <div className="ou-formfield__desc">{p.desc}</div>}
      {p.msg && <div className="ou-formfield__msg ou-formfield__msg--warning">{p.msg}</div>}
    </div>
  );
}

/** The head of the properties: the path, the frame, its time and size, its window title. */
export function Head({ head, path }: { head: RowHead; path: boolean }) {
  return (
    <div className="ou-stack ou-stack--gap-0">
      {path && <Text variant="caption" tone="muted">{head.path}</Text>}
      <div className="ou-stack ou-stack--row ou-stack--ai-baseline ou-stack--gap-2 ou-stack--wrap">
        <h2 className="ou-text ou-text--heading-s">{head.title}</h2>
        <Text variant="body-s" tone="muted">{head.meta}</Text>
      </div>
      {head.windowTitle && <Text variant="caption" tone="muted">{head.windowTitle}</Text>}
    </div>
  );
}

/** The role select (card 19.19): two lines in the list, the name alone in the field. */
export function RoleField(p: { select: RoleSelect; desc: string | null; onPick: (value: RoleKind) => void }) {
  return (
    <Field label="Роль" desc={p.desc}>
      <Select<RoleKind>
        className="tb-simed-recrole"
        size="s"
        fullWidth
        portal
        aria-label="Роль кадра"
        value={p.select.value}
        onChange={(v) => { if (v !== p.select.value) p.onPick(v); }}
        options={p.select.options.map((o) => ({
          value: o.value,
          disabled: o.disabled !== null,
          searchText: o.name,
          label: (
            <span className="tb-simed-recopt" title={o.disabled ?? undefined}>
              <span>{o.name}</span>
              <span className="tb-simed-recopt__hint ou-text ou-text--caption ou-text--tone-muted">
                {o.disabled ?? o.hint}
              </span>
            </span>
          ),
        }))}
      />
    </Field>
  );
}

/**
 * The field «Сцена» of a candidate or a fragment (card 19.23): the scenes with their miniatures; also the field
 * «Элемент» of a candidate of an element (card 19.60), by `label`.
 */
export function SceneField(p: {
  value: SceneValue | null;
  options: SceneOption[];
  desc: string | null;
  image: (frame: number) => string | undefined;
  onPick: (scene: SceneValue) => void;
  label?: string;
}) {
  const thumb = (o: SceneOption) => o.src ?? (o.image !== null ? p.image(o.image) : undefined);
  const label = p.label ?? "Сцена";
  return (
    <Field label={label} desc={p.desc}>
      <Select
        size="s"
        fullWidth
        portal
        aria-label={label}
        className="tb-simed-recrole"
        searchable={p.options.length > 10}
        value={p.value === null ? undefined : String(p.value)}
        onChange={(v) => {
          const o = p.options.find((x) => String(x.value) === v);
          if (o && o.value !== p.value) p.onPick(o.value);
        }}
        options={p.options.map((o) => ({
          value: String(o.value),
          searchText: o.name,
          icon: thumb(o) ? <img className="tb-simed-recopt__thumb" src={thumb(o)} alt="" /> : undefined,
          label: (
            <span className="tb-simed-recopt">
              <span>{o.name}</span>
              <span className="tb-simed-recopt__hint ou-text ou-text--caption ou-text--tone-muted">{o.caption}</span>
            </span>
          ),
        }))}
      />
    </Field>
  );
}

/** The name field of a scene or an element, with the way to the window title or back to the template. */
export function NameInput(p: { field: NameField; onName: (name: string) => void }) {
  const { field } = p;
  return (
    <Field label={field.label} desc={field.desc} msg={field.taken}>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
        <div className="ou-grow">
          <CommitInput
            value={field.value}
            label={field.label}
            onCommit={(v) => { p.onName(v.trim() === field.template ? "" : v); }}
          />
        </div>
        {field.own ? (
          <IconButton
            icon={<Icon name="rotate-ccw" size={16} />}
            aria-label="Вернуть название по шаблону"
            title="Вернуть название по шаблону"
            size="s"
            onClick={() => p.onName("")}
          />
        ) : field.hint ? (
          <IconButton
            icon={<Icon name="app-window" size={16} />}
            aria-label={`Взять название из заголовка окна: «${field.hint}»`}
            title={`Взять название из заголовка окна: «${field.hint}»`}
            size="s"
            onClick={() => p.onName(field.hint!)}
          />
        ) : null}
      </div>
    </Field>
  );
}

/** The events of a visit, one line each. */
export function Events({ lines }: { lines: EventLine[] }) {
  if (!lines.length) return <Text variant="body-s" tone="muted">Событий на кадре нет</Text>;
  return (
    <div className="ou-stack ou-stack--gap-2">
      {lines.map((l, i) => (
        <div key={i} className="ou-stack ou-stack--row ou-stack--ai-start ou-stack--gap-2">
          <span className="tb-simed-phead__ico"><Icon name={l.icon} size={16} /></span>
          <div className="ou-stack ou-stack--gap-0">
            <Text variant="body-s">{l.what}</Text>
            <Text variant="caption" tone="muted">{l.becomes}</Text>
          </div>
        </div>
      ))}
    </div>
  );
}

/** «Посещения» (cards 19.31, 19.35): every visit in the order of the pass, the selected one with its events. */
export function Visits(p: {
  lines: VisitLine[];
  current: number | null;
  events: EventLine[];
  /** Under the events of the selected visit: «Сделать финалом», the note of a key. */
  actions?: ReactNode;
  onVisit: (l: VisitLine) => void;
}) {
  return (
    <Field label={`Посещения · ${p.lines.length}`}>
      <div className="tb-simed-recvisits">
        {p.lines.map((l) => {
          const cur = l.visit.index === p.current;
          return (
            <div key={l.visit.index}>
              <button
                type="button"
                className={`tb-simed-recvisit${cur ? " is-current" : ""}`}
                aria-expanded={cur ? true : undefined}
                onClick={() => p.onVisit(l)}
              >
                <Text variant="body-s">{l.time}</Text>
                <Tag size="s" tone={l.tone}>{l.tag}</Tag>
                <Text variant="body-s" tone="muted">{l.done}</Text>
              </button>
              {cur && (
                <div className="tb-simed-recvisit__events ou-stack ou-stack--gap-2">
                  <Events lines={p.events} />
                  {p.actions}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Field>
  );
}

/** «В сцене» (cards 19.21, 19.22, 19.35): the frame used in the scene and what tells the selected frame from it. */
export function ScenePart(p: { block: SceneBlock; onUse: () => void; onCrop: () => void }) {
  const { block } = p;
  return (
    <Field label={block.title}>
      <div className="ou-stack ou-stack--gap-2">
        {block.kind === "single" && <Text variant="caption">{block.text}</Text>}
        {block.kind === "image" && (
          <>
            <div className="ou-stack ou-stack--row"><Tag size="s" tone="accent">В сцене</Tag></div>
            <Text variant="caption">{block.text}</Text>
          </>
        )}
        {block.kind === "candidate" && (
          <>
            <Text variant="caption">{block.text}</Text>
            {block.others.map((o) => (
              <span key={o} className="tb-simed-recscene__more"><Text variant="caption" tone="muted">{o}</Text></span>
            ))}
            <div className="ou-stack ou-stack--row ou-stack--gap-2 ou-stack--wrap">
              <Button variant="secondary" size="s" leadingIcon={<Icon name="image" />} onClick={p.onUse}>
                Использовать в сцене
              </Button>
              <span title={block.canCrop ? undefined : "Только у кандидата на замену: элемент уже вырезан"}>
                <Button variant="secondary" size="s" leadingIcon={<Icon name="crop" />} disabled={!block.canCrop}
                  onClick={p.onCrop}>
                  Вырезать элемент
                </Button>
              </span>
            </div>
            <Text variant="caption" tone="muted">{block.tip}</Text>
          </>
        )}
      </div>
    </Field>
  );
}

/** The properties of several selected rows (card 19.41). */
export function MultiPanel(p: {
  path: string;
  rows: { no: number; line: string }[];
  onUp: () => void;
  onDown: () => void;
}) {
  return (
    <div className="ou-stack ou-stack--gap-4">
      <div className="ou-stack ou-stack--gap-1">
        <Text variant="caption" tone="muted">{p.path}</Text>
        <h2 className="ou-text ou-text--heading-s">{`Выделено строк: ${p.rows.length}`}</h2>
        <Text variant="body-s" tone="muted">Ctrl — добавить строку, Shift — строки подряд</Text>
      </div>
      <Field label="Строки">
        <div className="ou-lgrid ou-lgrid--gap-1"
          style={{ gridTemplateColumns: "auto minmax(0,1fr)", columnGap: "var(--ou-space-4)" }}>
          {p.rows.map((r) => [
            <Text key={`a${r.no}`} variant="body-s" tone="muted">{`Строка ${r.no}`}</Text>,
            <Text key={`b${r.no}`} variant="body-s">{r.line}</Text>,
          ])}
        </div>
      </Field>
      <Field
        label="Перенос"
        desc={"Перетащите любую из выделенных строк или Alt+↑↓ — строки переносятся вместе, "
          + "порядок между ними сохраняется"}
      >
        <div className="ou-stack ou-stack--row ou-stack--gap-2">
          <Button variant="secondary" size="s" leadingIcon={<Icon name="arrow-up" />} onClick={p.onUp}>Выше</Button>
          <Button variant="secondary" size="s" leadingIcon={<Icon name="arrow-down" />} onClick={p.onDown}>Ниже</Button>
        </div>
      </Field>
      <Text variant="caption" tone="muted">
        Роль, название и сцена правятся у одной строки: клик по строке без Ctrl
      </Text>
    </div>
  );
}

/** The rows of «Клики в рамке»: a label and a value in two columns, as the inspector lists them. */
export function KeyValues({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <div className="ou-lgrid ou-lgrid--gap-1"
      style={{ gridTemplateColumns: "auto minmax(0,1fr)", columnGap: "var(--ou-space-4)" }}>
      {rows.map((r) => [
        <Text key={`a${r.label}`} variant="body-s" tone="muted">{r.label}</Text>,
        <Text key={`b${r.label}`} variant="body-s">{r.value}</Text>,
      ])}
    </div>
  );
}

/** The frame of a zone, a place or a fragment in numbers, the line of where it came from and the way back to it. */
export function RectField(p: {
  label: string;
  rect: Rect;
  found?: string;
  fitted?: boolean;
  back?: string;
  /** Under the numbers: where they count from (task Р22). */
  corner?: string;
  /** Under the field: what the frame is for (task Р25, card 19.38). */
  desc?: string;
  onRect: (r: Rect) => void;
  onReset?: () => void;
}) {
  return (
    <Field label={p.label} desc={p.desc}>
      <div className="ou-stack ou-stack--gap-1">
        <FrameFields box={p.rect} onCommit={(b) => p.onRect({ x: b.x, y: b.y, w: b.w, h: b.h })} />
        {p.corner && <Text variant="caption" tone="muted">{p.corner}</Text>}
        {p.found && (
          <div className="ou-stack ou-stack--row ou-stack--ai-start ou-stack--gap-2">
            <Text variant="caption" tone="muted">{p.found}</Text>
            <span className="ou-grow" />
            {p.fitted && p.onReset && (
              <IconButton
                icon={<Icon name="rotate-ccw" size={16} />}
                aria-label={p.back!}
                title={p.back}
                size="xs"
                onClick={p.onReset}
              />
            )}
          </div>
        )}
      </div>
    </Field>
  );
}

/**
 * «Сравнить со сценой» of a fragment (card 19.28): pressed — the image of the scene beside the frame.
 *
 * @param p - Whether the comparison is on and the switch.
 * @returns The button.
 */
export function CompareButton(p: { on: boolean; onToggle: () => void }) {
  return (
    <div className="ou-stack ou-stack--row">
      <Button variant="secondary" size="s" leadingIcon={<Icon name="columns-2" />} aria-pressed={p.on}
        onClick={p.onToggle}>
        Сравнить со сценой
      </Button>
    </div>
  );
}

/** Handlers of {@link ObjectPanel}. */
export interface ObjectHandlers {
  onRect: (r: Rect) => void;
  onReset: () => void;
  onConfirm: () => void;
  onRemove: () => void;
}

/**
 * The properties of the zone or the place selected on the frame (cards 19.13, 19.15–19.18, 19.32).
 *
 * @param p - What is selected and the handlers.
 * @returns The properties.
 */
export function ObjectPanel(h: { view: ObjectView } & ObjectHandlers) {
  const v = h.view;
  // On a fragment the numbers count from its corner (task Р22, cards 19.27, 19.30).
  const o = v.origin ?? { x: 0, y: 0 };
  const local = { ...v.rect, x: v.rect.x - o.x, y: v.rect.y - o.y };
  const commit = (b: Rect) => h.onRect({ x: b.x + o.x, y: b.y + o.y, w: b.w, h: b.h });
  const head = (
    <div className="ou-stack ou-stack--gap-1">
      <Text variant="caption" tone="muted">{v.path}</Text>
      <h2 className="ou-text ou-text--heading-s">{v.title}</h2>
      <Text variant="body-s" tone="muted">{v.line}</Text>
    </div>
  );
  if (v.kind === "addedZone" || v.kind === "addedField") {
    const zone = v.kind === "addedZone";
    return (
      <div className="ou-stack ou-stack--gap-4">
        {head}
        <Field label={zone ? "Рамка" : "Место поля"} desc={v.desc}>
          <div className="ou-stack ou-stack--gap-1">
            <FrameFields box={local} onCommit={commit} />
            {v.corner && <Text variant="caption" tone="muted">{v.corner}</Text>}
          </div>
        </Field>
        {zone ? (
          <Field label="Реакция" desc="Реакция задаётся после импорта, в свойствах зоны">
            <Text variant="body-s">Нет</Text>
          </Field>
        ) : (
          <Field label="Вид" desc="Вид и значение задаются после импорта, в свойствах поля">
            <Text variant="body-s">Текст</Text>
          </Field>
        )}
        <div className="ou-stack ou-stack--row">
          <Button variant="ghost" size="s" leadingIcon={<Icon name="trash-2" />} onClick={h.onRemove}>Удалить</Button>
        </div>
      </div>
    );
  }
  const d = v as Extract<ObjectView, { kind: "zone" | "field" }>;
  const zone = d.kind === "zone";
  return (
    <div className="ou-stack ou-stack--gap-4">
      {head}
      <RectField
        label={zone ? "Рамка" : "Место поля"}
        rect={local}
        found={d.found}
        fitted={d.fitted}
        back={zone ? "Вернуть найденную рамку" : "Вернуть найденное место"}
        corner={v.corner}
        onRect={commit}
        onReset={h.onReset}
      />
      {d.kind === "zone" ? (
        <>
          <Field label="Клики в рамке" desc={d.clicksDesc}><KeyValues rows={d.clicks} /></Field>
          <Field label="Реакция"><Text variant="body-s">{d.reaction}</Text></Field>
        </>
      ) : (
        <>
          {d.missed && (
            <Field label="Клик перед вводом" desc={d.missed.desc}><Text variant="body-s">{d.missed.text}</Text></Field>
          )}
          <Field label="Вид"><Text variant="body-s">Текст</Text></Field>
          <Field label="Значение" desc="Верное значение задаётся после импорта, в свойствах поля">
            <Text variant="body-s">{d.value}</Text>
          </Field>
        </>
      )}
      <div className="ou-stack ou-stack--row ou-stack--gap-2">
        <Button variant="secondary" size="s" leadingIcon={<Icon name="check" />} disabled={d.confirmed || d.fitted}
          onClick={h.onConfirm}>
          {zone ? "Границы верны" : "Место верно"}
        </Button>
        {zone && d.reaction === "Нет" && (
          <Button variant="ghost" size="s" leadingIcon={<Icon name="trash-2" />} onClick={h.onRemove}>Удалить</Button>
        )}
      </div>
      <Text variant="caption" tone="muted">
        {zone ? "Зона, подогнанная или подтверждённая здесь, придёт в сценарий без признака заготовки"
          : "Место, подогнанное или подтверждённое здесь, придёт в сценарий без признака заготовки"}
      </Text>
    </div>
  );
}

/** «Финал» of a row (cards 19.33, 19.34): what ends the run, the way back to the rule where the author marked it. */
export function FinalField({ field, onReset }: { field: NonNullable<FinalView["field"]>; onReset: () => void }) {
  return (
    <Field label="Финал" desc={field.desc}>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
        <span className="tb-simed-phead__ico"><Icon name="circle-stop" size={16} /></span>
        <Text variant="body-s">{field.text}</Text>
        <span className="ou-grow" />
        {field.own && (
          <IconButton
            icon={<Icon name="rotate-ccw" size={16} />}
            aria-label="Вернуть финал по правилу"
            title="Вернуть финал по правилу"
            size="s"
            onClick={onReset}
          />
        )}
      </div>
    </Field>
  );
}

/** «Сделать финалом» under the events of a visit (card 19.33). */
export function MakeFinal({ onMake }: { onMake: () => void }) {
  return (
    <div className="ou-stack ou-stack--row">
      <Button variant="secondary" size="s" leadingIcon={<Icon name="circle-stop" />} onClick={onMake}>
        Сделать финалом
      </Button>
    </div>
  );
}
