/**
 * @module features/sim-editor/recording/draft-view
 * @description What the editor shows of an import after it, plan of the recording import, stage И2, task Р19: the
 * report over the canvas, closed for good by × (decision 19, cards 19.49, 19.53, 19.54), and the line of a draft in the
 * properties with its confirm button and «Из записи» (cards 19.49, 19.52, 19.54, 19.55).
 */
import { Button, Text } from "@skillum/ui-kit";
import { Icon } from "../window/icons";
import type { DraftNote } from "./draft-note";
import type { ImportReport } from "./import-report";
import type { ImportMark } from "./marks";

/**
 * The report of an import over the canvas.
 *
 * @param p - The report and what × does.
 * @returns The banner.
 */
export function ImportReportBanner(p: { report: ImportReport; onClose: () => void }) {
  return (
    <div className="ou-banner ou-banner--warning ou-banner--sm" role="status">
      <span className="ou-banner__ico"><Icon name="triangle-alert" size={16} /></span>
      <div className="ou-banner__body">
        <div className="ou-banner__title">{p.report.title}</div>
        {p.report.lines.length > 0 && (
          <div className="ou-banner__desc">
            <div className="ou-stack ou-stack--gap-2">
              {p.report.lines.map((l, i) => (
                <div key={i} className="ou-stack ou-stack--gap-0">
                  <Text variant="body-s">{l.text}</Text>
                  {l.detail && <Text variant="caption" tone="muted">{l.detail}</Text>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <button type="button" className="ou-banner__close" aria-label="Закрыть отчёт" onClick={p.onClose}>
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}

/**
 * The line of a draft in the properties and «Из записи».
 *
 * @param p - The note and what the confirm button does.
 * @returns The banner and the facts.
 */
export function DraftBanner(p: { note: DraftNote; onConfirm: (m: ImportMark) => void }) {
  const { note } = p;
  return (
    <>
      {note.text && (
        <div className="ou-banner ou-banner--warning ou-banner--sm" role="status">
          <span className="ou-banner__ico"><Icon name="triangle-alert" size={16} /></span>
          <div className="ou-banner__body">
            <div className="ou-banner__desc">{note.text}</div>
            {note.confirm && (
              <div className="ou-stack ou-stack--row ou-stack--gap-2">
                <Button variant="secondary" size="s" leadingIcon={<Icon name="check" />}
                  onClick={() => p.onConfirm(note.confirm!.mark)}>
                  {note.confirm.label}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
      {note.facts.length > 0 && (
        <div className="ou-formfield">
          <span className="ou-formfield__lbl">Из записи</span>
          <dl className="tb-simed-kv">
            {note.facts.map(([a, b]) => <div key={a} style={{ display: "contents" }}><dt>{a}</dt><dd>{b}</dd></div>)}
          </dl>
        </div>
      )}
    </>
  );
}
