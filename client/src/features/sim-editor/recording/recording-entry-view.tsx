/**
 * @module features/sim-editor/recording/recording-entry-view
 * @description What the author sees of the entries of the recording import, plan of the recording import, stage И2,
 * task Р13, worded as the accepted wireframe states: the card «Запись прохода» of the start screen by the system of the
 * browser (cards 19.1, 19.2), the window «Рекордер прохода» with every file of the recorder and its guide (card 19.59),
 * the refusal window «Не удалось импортировать запись» (cards 19.56, 19.57) and the hidden file chooser of the import.
 */
import { Button, ModalDialog, Text } from "@skillum/ui-kit";
import { Icon } from "../window/icons";
import { refusalText } from "./archive";
import {
  GUIDE_NOT_BUILT,
  KIND_TEXT,
  OTHER_SYSTEM_CAPTION,
  RECORDER_GUIDE_TITLE,
  RECORDER_GUIDE_TOPICS,
  RECORDER_GUIDE_URL,
  RECORDER_NOT_BUILT,
  downloadCaption,
  downloadLabel,
  fileKindLabel,
  recorderFileUrl,
  startDownload,
  systemFile,
  windowFiles,
  type BrowserSystem,
  type RecorderFile,
  type RecorderInfo,
} from "./recorder-files";
import { RECORDING_ACCEPT, type RecordingEntry } from "./use-recording-entry";

/** What the recorder is, the head of its window (card 19.59). */
const RECORDER_ABOUT = "Программа для компьютера автора: снимает проход по системе и сохраняет его файлом .skrec.";

/** How a recording gets here, the first line of the window (card 19.59). */
const RECORDER_HOWTO = "Запустите рекордер, выберите окно системы и пройдите задание. Файл записи откройте здесь: "
  + "«Файл › Импортировать запись прохода…» или бросьте его на холст.";

/** Downloads a file of the recorder. */
const download = (f: RecorderFile) => startDownload(recorderFileUrl(f.name), f.name);

/** Props of the download button. */
interface DownloadProps {
  file: RecorderFile;
  label: string;
  variant?: "ghost" | "secondary";
}

/** «Скачать…» of a file: its name, kind and size in the tip. */
function DownloadButton({ file, label, variant = "ghost" }: DownloadProps) {
  return (
    <Button
      variant={variant}
      size="s"
      leadingIcon={<Icon name="download" />}
      title={`${file.name} · ${fileKindLabel(file)}`}
      onClick={() => download(file)}
    >
      {label}
    </Button>
  );
}

/** «Руководство пользователя» / «Скачать PDF»: unavailable with a tip in a build without the PDF. */
function GuideButton(p: { info: RecorderInfo | null | undefined; label?: string }) {
  const { info, label = "Руководство пользователя" } = p;
  const built = info?.guide === true;
  const button = (
    <Button
      variant="ghost"
      size="s"
      leadingIcon={<Icon name="book-open" />}
      title={built ? `${RECORDER_GUIDE_TITLE} · PDF` : undefined}
      disabled={!built}
      onClick={() => startDownload(RECORDER_GUIDE_URL)}
    >
      {label}
    </Button>
  );
  return built ? button : <span title={GUIDE_NOT_BUILT}>{button}</span>;
}

/** Props of {@link RecordingStartCard}. */
export interface RecordingStartCardProps {
  entry: RecordingEntry;
  /** The manifest: `undefined` while it is read, `null` — no recorder in the build. */
  info: RecorderInfo | null | undefined;
  system: BrowserSystem;
  /** Opens the window «Рекордер прохода». */
  onRecorder: () => void;
}

/**
 * The card «Запись прохода» under the uploader of the start screen (cards 19.1, 19.2).
 *
 * @param p - The entry, the manifest, the system of the browser and the window of the files.
 * @returns The card.
 */
export function RecordingStartCard({ entry, info, system, onRecorder }: RecordingStartCardProps) {
  const own = system === "other" ? null : systemFile(info ?? null, system);
  return (
    <div className="ou-card ou-card--outlined ou-card--sm">
      <div className="ou-card__header">
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <span className="tb-simed-phead__ico"><Icon name="film" size={20} /></span>
          <h3 className="ou-text ou-text--heading-s">Запись прохода</h3>
        </div>
      </div>
      <div className="ou-card__body">
        <div className="ou-stack ou-stack--gap-2">
          <Text variant="body-s">
            Пройдите задание в системе с рекордером прохода: он снимет кадры, клики и клавиши. Из файла записи редактор
            соберёт черновик сценария — сцены, зоны с переходами и слои.
          </Text>
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
            <Button
              variant="secondary" size="s" leadingIcon={<Icon name="film" />} disabled={entry.reading}
              onClick={entry.pick}
            >
              Импортировать запись прохода…
            </Button>
          </div>
          {own && info && system !== "other" ? (
            <>
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
                <DownloadButton file={own} label={downloadLabel(system)} />
                <Button variant="ghost" size="s" onClick={onRecorder}>Другие системы…</Button>
                <GuideButton info={info} />
              </div>
              <Text variant="caption" tone="muted">{downloadCaption(info, system, own)}</Text>
            </>
          ) : (
            <>
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
                <Button variant="ghost" size="s" leadingIcon={<Icon name="film" />} onClick={onRecorder}>
                  Рекордер прохода…
                </Button>
                <GuideButton info={info} />
              </div>
              {system === "other" && <Text variant="caption" tone="muted">{OTHER_SYSTEM_CAPTION}</Text>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Props of {@link RecorderDialog}. */
export interface RecorderDialogProps {
  open: boolean;
  onClose: () => void;
  info: RecorderInfo | null | undefined;
  system: BrowserSystem;
}

/**
 * The window «Рекордер прохода» (card 19.59): every file of the recorder, the file of the system of the browser first,
 * and the user guide.
 *
 * @param p - Open, close, the manifest and the system of the browser.
 * @returns The window.
 */
export function RecorderDialog({ open, onClose, info, system }: RecorderDialogProps) {
  const version = info ? `Версия ${info.recorder}, формат записи — версия ${info.format.version}` : null;
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      size="m"
      icon={<Icon name="film" size={20} />}
      iconTone="info"
      title="Рекордер прохода"
      description={`${RECORDER_ABOUT}${version ? ` ${version}` : ""}`}
      footer={<Button variant="primary" onClick={onClose}>Закрыть</Button>}
    >
      <div className="ou-stack ou-stack--gap-3">
        <Text variant="body-s">{RECORDER_HOWTO}</Text>
        {info ? (
          <div className="ou-stack ou-stack--gap-2">
            {windowFiles(info, system).map(({ file, offered }) => (
              <div key={file.name} className="ou-card ou-card--outlined ou-card--sm">
                <div className="ou-card__header">
                  <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
                    <div className="ou-stack ou-stack--gap-0">
                      <Text variant="body-s">{KIND_TEXT[file.kind].os}</Text>
                      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
                        <Text variant="mono-s">{file.name}</Text>
                        <Text variant="caption" tone="muted">{fileKindLabel(file)}</Text>
                      </div>
                    </div>
                    <span className="ou-grow" />
                    <DownloadButton file={file} label="Скачать" variant={offered ? "secondary" : "ghost"} />
                  </div>
                </div>
                <div className="ou-card__body">
                  <Text variant="caption" tone="muted">{KIND_TEXT[file.kind].run}</Text>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Text variant="body-s" tone="muted">{info === null ? RECORDER_NOT_BUILT : "Список файлов читается…"}</Text>
        )}
        <div className="ou-card ou-card--outlined ou-card--sm">
          <div className="ou-card__header">
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
              <div className="ou-stack ou-stack--gap-0">
                <Text variant="body-s">Руководство пользователя</Text>
                <Text variant="caption" tone="muted">{RECORDER_GUIDE_TITLE}</Text>
              </div>
              <span className="ou-grow" />
              <GuideButton info={info} label="Скачать PDF" />
            </div>
          </div>
          <div className="ou-card__body"><Text variant="caption" tone="muted">{RECORDER_GUIDE_TOPICS}</Text></div>
        </div>
        <Text variant="caption" tone="muted">
          Файлы и руководство отдаёт эта платформа: интернет и внешние сайты не нужны.
        </Text>
      </div>
    </ModalDialog>
  );
}

/** Props of {@link RecordingRefusalDialog}. */
export interface RecordingRefusalDialogProps {
  entry: RecordingEntry;
  info: RecorderInfo | null | undefined;
  system: BrowserSystem;
}

/**
 * The window «Не удалось импортировать запись» (cards 19.56, 19.57): the reason, what to do, and for another format
 * version the recorder of this platform.
 *
 * @param p - The entry, the manifest and the system of the browser.
 * @returns The window.
 */
export function RecordingRefusalDialog({ entry, info, system }: RecordingRefusalDialogProps) {
  const r = entry.refused;
  const text = r ? refusalText(r.refusal, info?.recorder ?? "") : null;
  const own = r?.refusal.kind === "other-version" && system !== "other" ? systemFile(info ?? null, system) : null;
  return (
    <ModalDialog
      open={r !== null}
      onClose={entry.closeRefused}
      size="m"
      icon={<Icon name="circle-x" size={20} />}
      iconTone="danger"
      title="Не удалось импортировать запись"
      description={r ? `«${r.name}»` : undefined}
      footer={(
        <>
          {own && system !== "other" && <DownloadButton file={own} label={downloadLabel(system)} />}
          <Button variant="secondary" leadingIcon={<Icon name="upload" />} onClick={entry.pickAnother}>
            Выбрать другой файл
          </Button>
          <Button variant="primary" onClick={entry.closeRefused}>Закрыть</Button>
        </>
      )}
    >
      <div className="ou-stack ou-stack--gap-3">
        {text && (
          <div className="ou-banner ou-banner--error ou-banner--sm">
            <span className="ou-banner__ico"><Icon name="circle-x" size={16} /></span>
            <div className="ou-banner__body">
              <div className="ou-banner__title">{text.title}</div>
              {text.detail && <div className="ou-banner__desc">{text.detail}</div>}
            </div>
          </div>
        )}
        <Text variant="body-s" tone="muted">Сценарий не изменился.</Text>
      </div>
    </ModalDialog>
  );
}

/**
 * The hidden file chooser of the import: recordings only (card 19.57).
 *
 * @param p - The entry.
 * @returns The input.
 */
export function RecordingInput({ entry }: { entry: RecordingEntry }) {
  return (
    <input
      ref={entry.input}
      type="file"
      hidden
      accept={RECORDING_ACCEPT}
      aria-label="Импортировать запись прохода"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void entry.open(file);
      }}
    />
  );
}
