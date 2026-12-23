/**
 * @module features/sim-editor/inspector/cost-fields
 * @description The cost of actions in the inspector (plan Э7, task 3; decision 110): «Цена клика» of a zone (card
 * 7.6) and «Цена нажатия» of a key binding (card 7.1) — an empty field reads «N · как в сценарии», an own value comes
 * with «Вернуть как в сценарии» (↺) and the link «Цены действий в настройках сценария»; the table «Стоимость
 * действий» of the scenario (card 8.2) — a row per action kind, an empty cell is the system default. Numbers are
 * written with a decimal comma, as the wireframes write them.
 */
import { DataGrid, FormField, IconButton, type DataGridColumn } from "@skillum/ui-kit";
import type { ActionCosts, ActionKind } from "@shared/sim/contract";
import { DEFAULT_ACTION_COSTS, kindCost } from "@shared/sim/costs";
import { Icon } from "../window/icons";
import { CommitInput } from "./fields";

/** The message under a cost field that is not a number from zero. */
export const COST_ERROR = "Число от 0";

/** The message under a share field outside `(0; 1]`. */
export const SHARE_ERROR = "Доля больше 0 и не больше 1";

/**
 * A number as the wireframes write it: a decimal comma.
 *
 * @param n - The number.
 * @returns The text.
 */
export const decimalText = (n: number): string => String(Math.round(n * 1000) / 1000).replace(".", ",");

/**
 * Reads a number typed with a comma or a point.
 *
 * @param text - The typed text.
 * @returns The number, `null` for an empty field, `NaN` for anything else.
 */
export function parseDecimal(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  return /^\d+([.,]\d+)?$/.test(t) ? Number(t.replace(",", ".")) : Number.NaN;
}

/** The rows of «Стоимость действий» in the order of the wireframe (card 8.2); `fieldKey` is not shown. */
export const COST_ROWS: readonly { kind: ActionKind; title: string }[] = [
  { kind: "click", title: "Клик" },
  { kind: "dblclick", title: "Двойной клик" },
  { kind: "rightclick", title: "Правый клик" },
  { kind: "hover", title: "Наведение" },
  { kind: "drag", title: "Перетаскивание" },
  { kind: "key", title: "Клавиши, Enter на зоне" },
  { kind: "focus", title: "Шаг фокуса" },
  { kind: "field", title: "Фиксация поля" },
  // Step 10: a series of scrolling; each screen of its path adds half of it (v2-design.md, subsection 1.4).
  { kind: "scroll", title: "Прокрутка (за экран — ещё половина)" },
];

/** Props of {@link PriceField}. */
export interface PriceFieldProps {
  label: string;
  /** The own cost, if any. */
  own?: number;
  /** The cost the object takes without its own: from the scenario or the system. */
  inherited: number;
  hint: string;
  /** A new own cost; `null` — «как в сценарии». */
  onCommit: (cost: number | null) => void;
  /** «Цены действий в настройках сценария». */
  onGoSettings?: () => void;
}

/**
 * «Цена клика» or «Цена нажатия»: an own cost or «как в сценарии».
 *
 * @param p - The cost and what applies it.
 * @returns The field with its link.
 */
export function PriceField(p: PriceFieldProps) {
  return (
    <div className="ou-stack ou-stack--gap-2">
      <FormField label={p.label} hint={p.hint}>
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <CommitInput
            value={p.own === undefined ? "" : decimalText(p.own)}
            label={p.label}
            width={200}
            placeholder={`${decimalText(p.inherited)} · как в сценарии`}
            onCommit={(v) => {
              const n = parseDecimal(v);
              if (Number.isNaN(n)) return COST_ERROR;
              p.onCommit(n);
              return null;
            }}
          />
          {p.own !== undefined && (
            <IconButton
              icon={<Icon name="rotate-ccw" size={14} />}
              aria-label="Вернуть как в сценарии"
              title="Вернуть как в сценарии"
              size="xs"
              onClick={() => p.onCommit(null)}
            />
          )}
        </div>
      </FormField>
      <a
        className="tb-simed-goto"
        href="#"
        aria-disabled={!p.onGoSettings}
        onClick={(e) => { e.preventDefault(); p.onGoSettings?.(); }}
      >
        Цены действий в настройках сценария
        <Icon name="arrow-right" size={14} />
      </a>
    </div>
  );
}

/** Props of {@link CostsTable}. */
export interface CostsTableProps {
  costs?: ActionCosts;
  /** The new costs of the scenario; a kind left out is the system default. */
  onCommit: (costs: ActionCosts) => void;
}

/**
 * «Стоимость действий»: a row per action kind (card 8.2).
 *
 * @param p - The costs of the scenario and what applies them.
 * @returns The table.
 */
export function CostsTable(p: CostsTableProps) {
  const columns: DataGridColumn<(typeof COST_ROWS)[number]>[] = [
    { key: "title", header: "Действие", render: (r) => r.title },
    {
      key: "cost",
      header: "Шагов",
      align: "center",
      width: "96px",
      render: (r) => (
        <CommitInput
          value={decimalText(kindCost(r.kind, p.costs))}
          label={r.title}
          width={72}
          placeholder={decimalText(DEFAULT_ACTION_COSTS[r.kind])}
          onCommit={(v) => {
            const n = parseDecimal(v);
            if (Number.isNaN(n)) return COST_ERROR;
            const own = n === null || n === DEFAULT_ACTION_COSTS[r.kind] ? undefined : n;
            p.onCommit({ ...(p.costs ?? {}), [r.kind]: own });
            return null;
          }}
        />
      ),
    },
  ];
  return <DataGrid columns={columns} rows={[...COST_ROWS]} rowKey={(r) => r.kind} />;
}
