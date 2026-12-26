/**
 * @module features/sim-editor/recording/import-upload-view
 * @description The upload of the frames in the import window, plan of the recording import, stage И2, task Р18 (cards
 * 19.47, 19.48): the tags of the rows, the properties of the selected frame and the progress where the summary stands.
 *
 * - **Tags.** A frame that goes to the gallery is «ждёт», «загружается», «загружен», «сжат с потерями» or «не
 *   загружен»; a frame that does not — «кандидат», «в панораме», «пропущен».
 * - **Properties.** Of a frame compressed: the banner of the compression and the sizes of each step; of a frame the
 *   server failed on: the reason and the promise that the scenario did not change; of a frame too heavy or too large:
 *   why its scenes are not made.
 * - **Progress.** The line «Загрузка кадров: 5 из 6 · Кадр 8», the count of the frames compressed with losses, the bar.
 */
import { ProgressBar, Text } from "@skillum/ui-kit";
import type { Tone } from "@skillum/ui-kit";
import { MAX_IMAGE_BYTES, megabytes } from "@shared/sim/limits";
import { Icon } from "../window/icons";
import type { ImportModel } from "./import-session";
import { Field } from "./import-side";
import { uploadLine, weight, type Compression, type FrameStatus, type UploadState } from "./import-upload";

/** A tag of a row during the upload. */
export interface UploadTag {
  text: string;
  tone: Tone;
}

const STATUS: Record<FrameStatus, UploadTag> = {
  waiting: { text: "ждёт", tone: "neutral" },
  loading: { text: "загружается", tone: "info" },
  done: { text: "загружен", tone: "success" },
  lossy: { text: "сжат с потерями", tone: "warning" },
  failed: { text: "не загружен", tone: "error" },
  refused: { text: "не загружен", tone: "error" },
};

/**
 * The tags of the frames during the upload.
 *
 * @param m - The model.
 * @param s - The upload.
 * @returns The tag by frame.
 */
export function uploadTags(m: ImportModel, s: UploadState): Map<number, UploadTag> {
  const out = new Map<number, UploadTag>();
  for (const f of m.analysis.rec.frames) {
    const st = s.status.get(f.id);
    if (st) {
      out.set(f.id, STATUS[st]);
      continue;
    }
    const r = m.analysis.roles.roles.get(f.id);
    if (r?.kind === "candidate") out.set(f.id, { text: "кандидат", tone: "neutral" });
    else if (r?.kind === "scroll") out.set(f.id, { text: "в панораме", tone: "neutral" });
    else if (r?.kind === "skip") out.set(f.id, { text: "пропущен", tone: "neutral" });
  }
  return out;
}

const LIMIT = megabytes(MAX_IMAGE_BYTES).replace(",0", "");

/** The steps of the compression of a frame, as «Сжатие» lists them. */
function compressionRows(c: Exclude<Compression, { kind: "none" }>): { label: string; value: string }[] {
  const rows = [{ label: "PNG из записи", value: weight(c.png) }];
  if (c.kind === "lossless") {
    rows.push({ label: "WebP без потерь", value: `${weight(c.size)} · загружен` });
    return rows;
  }
  if (c.lossless !== null) rows.push({ label: "WebP без потерь", value: weight(c.lossless) });
  rows.push({ label: `WebP качества ${Math.round(c.quality * 100)}`, value: `${weight(c.size)} · загружен` });
  return rows;
}

/** A banner of the properties. */
function Banner(p: { tone: "warning" | "error"; title: string; desc: string }) {
  return (
    <div className={`ou-banner ou-banner--${p.tone} ou-banner--sm`} role={p.tone === "error" ? "alert" : "status"}>
      <span className="ou-banner__ico">
        <Icon name={p.tone === "error" ? "circle-x" : "triangle-alert"} size={16} />
      </span>
      <div className="ou-banner__body">
        <div className="ou-banner__title">{p.title}</div>
        <div className="ou-banner__desc">{p.desc}</div>
      </div>
    </div>
  );
}

/**
 * The properties of a frame during the upload (cards 19.47, 19.48): what became of it.
 *
 * @param p - The upload and the frame.
 * @returns The banners and the sizes, or nothing to say.
 */
export function UploadPanel(p: { upload: UploadState; frame: number }) {
  const { upload, frame } = p;
  const c = upload.compression.get(frame);
  if (upload.error?.frame === frame) {
    return (
      <Banner tone="error" title="Кадр не загружен"
        desc={`${upload.error.text}. Сценарий не изменился: сцены создаются после последнего кадра`} />
    );
  }
  const refused = upload.refused.get(frame);
  if (refused) {
    return (
      <Banner tone="error" title="Кадр не загружен"
        desc={`${refused}: его сцены не будут созданы, переход к ним ведёт на следующую сцену; строка в отчёте`} />
    );
  }
  if (!c || c.kind === "none") {
    const st = upload.status.get(frame);
    if (!st) return <Text variant="body-s" tone="muted">Кадр в галерею не идёт</Text>;
    return <Text variant="body-s" tone="muted">{`Кадр ${STATUS[st].text}`}</Text>;
  }
  const rows = compressionRows(c);
  return (
    <>
      {c.kind === "lossy" && (
        <Banner tone="warning" title="Кадр сжат с потерями"
          desc={`PNG ${weight(c.png)}${c.lossless !== null ? `, WebP без потерь ${weight(c.lossless)}` : ""} — `
            + `тяжелее ${LIMIT}; загружен WebP качества ${Math.round(c.quality * 100)}, ${weight(c.size)}. Отличие на `
            + "глаз не видно; строка в отчёте"} />
      )}
      <Field label="Сжатие">
        <div className="ou-lgrid ou-lgrid--gap-1"
          style={{ gridTemplateColumns: "auto minmax(0,1fr)", columnGap: "var(--ou-space-4)" }}>
          {rows.map((r) => [
            <Text key={`a${r.label}`} variant="body-s" tone="muted">{r.label}</Text>,
            <Text key={`b${r.label}`} variant="body-s">{r.value}</Text>,
          ])}
        </div>
      </Field>
    </>
  );
}

/**
 * The progress of the upload where the summary stands (cards 19.47, 19.48).
 *
 * @param p - The upload.
 * @returns The line and the bar.
 */
export function UploadProgress({ upload }: { upload: UploadState }) {
  const line = uploadLine(upload);
  return (
    <div className="ou-stack ou-stack--gap-1 tb-simed-recprogress">
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
        <Text variant="body-s">{line.text}</Text>
        <span className="ou-grow" />
        {line.lossy > 0 && <Text variant="body-s" tone="muted">{`сжат с потерями ${line.lossy}`}</Text>}
      </div>
      <ProgressBar value={line.pct} size="s" hideHeader label={line.text} />
    </div>
  );
}
