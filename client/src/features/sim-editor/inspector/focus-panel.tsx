/**
 * @module features/sim-editor/inspector/focus-panel
 * @description «Порядок обхода» of a scene in the inspector (plan Э7, task 4; card 7.2): «Фокус при входе» — «Нет
 * фокуса» or a target of the order, «Кнопка по умолчанию» — «Нет» or a zone of the order, the table «Порядок Tab» with
 * the grip, «№», «Что», «Вид» and «Убрать из обхода», «Добавить в обход» and «Задать кликами». A row is moved by its
 * grip with the pointer (decision Э7-10): the row under the pointer is marked, and letting go is one edit.
 */
import { Button, DataGrid, FormField, IconButton, Select, Text, type DataGridColumn } from "@skillum/ui-kit";
import { useRef, useState, type HTMLAttributes } from "react";
import type { Scenario, Scene } from "@shared/sim/contract";
import { focusCandidates, focusItems, moveFocus, removeFromFocus, setFocusDefault, setFocusInitial, type FocusItem } from "../document/focus-order";
import { Icon } from "../window/icons";
import type { ApplyEdit } from "./object-panels";

/** The kind of a row as the wireframe names it. */
const KIND_TITLE: Record<FocusItem["kind"], string> = { zone: "зона", field: "поле" };

/** Props of {@link FocusOrderPanel}. */
export interface FocusOrderPanelProps {
  scenario: Scenario;
  device: string;
  scene: Scene;
  apply: ApplyEdit;
  /** «Добавить в обход»: the menu of what can still enter the order, under the button. */
  onAddMenu?: (at: { x: number; y: number }, items: FocusItem[]) => void;
  /** «Задать кликами» (card 7.11); absent — the button waits for its stage. */
  onClicks?: () => void;
}

/** A row of the table with its index. */
type Row = FocusItem & { i: number };

/**
 * The properties of the Tab order of a scene.
 *
 * @param p - The scene and what applies a change.
 * @returns The fields and the table.
 */
export function FocusOrderPanel(p: FocusOrderPanelProps) {
  const { scenario: s, device: d, scene, apply } = p;
  const sc = scene.id;
  const items = focusItems(s, scene);
  const candidates = focusCandidates(s, scene);
  const zones = items.filter((i) => i.kind === "zone");
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;

  /** The index of the row under a viewport point. */
  const rowAt = (x: number, y: number): number | null => {
    const tr = document.elementFromPoint(x, y)?.closest("tr[data-focus-row]");
    const n = tr ? Number(tr.getAttribute("data-focus-row")) : Number.NaN;
    return Number.isInteger(n) ? n : null;
  };

  const columns: DataGridColumn<Row>[] = [
    {
      key: "grip",
      header: "",
      width: "28px",
      render: (r) => (
        <span
          className="tb-simed-grip"
          aria-label={`Перетащить «${r.title}»`}
          title="Перетащить"
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ from: r.i, over: r.i });
          }}
          onPointerMove={(e) => {
            const cur = dragRef.current;
            if (!cur) return;
            const over = rowAt(e.clientX, e.clientY);
            if (over !== null && over !== cur.over) setDrag({ ...cur, over });
          }}
          onPointerUp={() => {
            const cur = dragRef.current;
            setDrag(null);
            if (cur && cur.from !== cur.over) apply("Изменить порядок обхода", (x) => moveFocus(x, d, sc, cur.from, cur.over));
          }}
          onPointerCancel={() => setDrag(null)}
        >
          <Icon name="grip-vertical" size={14} />
        </span>
      ),
    },
    { key: "n", header: "№", align: "center", width: "40px", render: (r) => String(r.i + 1) },
    { key: "title", header: "Что", render: (r) => r.title },
    { key: "kind", header: "Вид", render: (r) => KIND_TITLE[r.kind] },
    {
      key: "remove",
      header: "",
      width: "36px",
      render: (r) => (
        <IconButton
          icon={<Icon name="x" size={14} />}
          aria-label="Убрать из обхода"
          title="Убрать из обхода"
          size="xs"
          onClick={() => apply("Убрать из обхода", (x) => removeFromFocus(x, d, sc, r.target))}
        />
      ),
    },
  ];

  const initial = scene.focus?.initial ?? "";
  const def = scene.focus?.default ?? "";
  return (
    <>
      <FormField label="Фокус при входе">
        <Select
          size="s"
          fullWidth
          aria-label="Фокус при входе"
          value={initial}
          options={[{ value: "", label: "Нет фокуса" }, ...items.map((i) => ({ value: i.target, label: i.title }))]}
          onChange={(v) => apply("Фокус при входе", (x) => setFocusInitial(x, d, sc, v || null))}
        />
      </FormField>
      <FormField label="Кнопка по умолчанию">
        <Select
          size="s"
          fullWidth
          aria-label="Кнопка по умолчанию"
          value={def}
          options={[{ value: "", label: "Нет" }, ...zones.map((i) => ({ value: i.target.slice(5), label: i.title }))]}
          onChange={(v) => apply("Кнопка по умолчанию", (x) => setFocusDefault(x, d, sc, v || null))}
        />
      </FormField>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
        <h3 className="ou-text ou-text--heading-s">Порядок Tab</h3>
        <span className="ou-grow" />
        <Button
          variant="secondary"
          size="s"
          leadingIcon={<Icon name="mouse-pointer-click" />}
          disabled={!p.onClicks || items.length + candidates.length === 0}
          title={p.onClicks ? undefined : "Появится на следующих этапах редактора"}
          onClick={p.onClicks}
        >
          Задать кликами
        </Button>
      </div>
      {items.length ? (
        <DataGrid<Row>
          columns={columns}
          rows={items.map((it, i) => ({ ...it, i }))}
          rowKey={(r) => r.target}
          rowProps={(r) => ({
            "data-focus-row": String(r.i),
            className: drag && drag.over === r.i && drag.from !== r.i ? (drag.from < r.i ? "tb-simed-drop-after" : "tb-simed-drop-before") : undefined,
          }) as HTMLAttributes<HTMLTableRowElement>}
        />
      ) : <Text variant="body-s" tone="muted">В обходе ничего нет: Tab на этой сцене никуда не ведёт</Text>}
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Button
          variant="ghost"
          size="s"
          leadingIcon={<Icon name="plus" />}
          disabled={!candidates.length || !p.onAddMenu}
          title={candidates.length ? undefined : "Всё, что берёт фокус, уже в обходе"}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            p.onAddMenu?.({ x: r.left, y: r.bottom + 4 }, candidates);
          }}
        >
          Добавить в обход
        </Button>
      </div>
    </>
  );
}
