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
 */
import type { ReactNode } from "react";
import { Button, IconButton, Select, Tag, Text } from "@skillum/ui-kit";
import { CommitInput } from "../inspector/fields";
import { Icon } from "../window/icons";
import type {
  EventLine,
  NameField,
  RoleKind,
  RoleSelect,
  RowHead,
  SceneBlock,
  SceneOption,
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

/** The field «Сцена» of a candidate or a fragment (card 19.23): the scenes with their miniatures. */
export function SceneField(p: {
  value: number | null;
  options: SceneOption[];
  desc: string | null;
  image: (frame: number) => string | undefined;
  onPick: (first: number) => void;
}) {
  return (
    <Field label="Сцена" desc={p.desc}>
      <Select
        size="s"
        fullWidth
        portal
        aria-label="Сцена"
        searchable={p.options.length > 10}
        value={p.value === null ? undefined : String(p.value)}
        onChange={(v) => { if (Number(v) !== p.value) p.onPick(Number(v)); }}
        options={p.options.map((o) => ({
          value: String(o.first),
          searchText: o.name,
          icon: p.image(o.image) ? <img className="tb-simed-recopt__thumb" src={p.image(o.image)} alt="" /> : undefined,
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
              {cur && <div className="tb-simed-recvisit__events"><Events lines={p.events} /></div>}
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
