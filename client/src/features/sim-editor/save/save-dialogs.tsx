/**
 * @module features/sim-editor/save/save-dialogs
 * @description The dialogs and the banner of saving in the editor window, worded as the accepted
 * wireframe states: the restore banner (`restore`, card 13.6), the version conflict (`conflict`, 13.7),
 * closing with unsaved edits (`save-close`, 13.4), returning the published version (`save-revert`,
 * 13.5), replacing the scenario with a file (`load-confirm`, 13.9) and a file that was not read
 * (`load-error`, 13.10).
 */
import { Button, ModalDialog, Text } from "@skillum/ui-kit";
import type { Scenario } from "@shared/sim/contract";
import { OLD_FORMAT_REASON } from "@shared/sim/upgrade";
import { Icon } from "../window/icons";
import { plural, stampLabel, timeLabel } from "../window/save-status";
import type { SaveApi } from "./use-save";

/**
 * The restore banner of an autosave a closed window left (card 13.6).
 *
 * @param p - The save state.
 * @returns The banner, or nothing.
 */
export function RestoreBanner({ save }: { save: SaveApi }) {
  if (!save.banner) return null;
  const at = stampLabel(save.banner.at);
  return (
    <div className="tb-simed-banner">
      <div className="ou-banner ou-banner--warning">
        <span className="ou-banner__ico"><Icon name="triangle-alert" size={18} /></span>
        <div className="ou-banner__body">
          <div className="ou-banner__title">{at ? `Есть несохранённые изменения от ${at}` : "Есть несохранённые изменения"}</div>
          <div className="ou-banner__desc">
            Редактор закрылся, не сохранив их; они остались в автокопии. Восстановленные изменения вернутся несохранёнными — их можно проверить и сохранить.
          </div>
        </div>
        <div className="ou-banner__actions">
          <Button variant="ghost" size="s" onClick={() => void save.dropAutosave()}>Удалить</Button>
          <Button variant="primary" size="s" onClick={save.restore}>Восстановить</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * The summary of a scenario read from a file: «16 сцен · 13 изображений · 1 устройство».
 *
 * @param s - The scenario.
 * @returns The line.
 */
export function fileSummary(s: Scenario): string {
  const scenes = s.variants.reduce((n, v) => n + v.scenes.length, 0);
  return [
    plural(scenes, ["сцена", "сцены", "сцен"]),
    plural(s.media.length, ["изображение", "изображения", "изображений"]),
    plural(s.variants.length, ["устройство", "устройства", "устройств"]),
  ].join(" · ");
}

/** Props of {@link SaveDialogs}. */
export interface SaveDialogsProps {
  save: SaveApi;
  /** Opens the file chooser again («Выбрать другой файл»). */
  onPickFile: () => void;
}

/**
 * The dialogs of saving; at most one is open.
 *
 * @param p - The save state and the file chooser.
 * @returns The dialogs.
 */
export function SaveDialogs({ save, onPickFile }: SaveDialogsProps) {
  const { facts } = save;
  const savedAt = timeLabel(facts.savedAt);
  const publishedAt = timeLabel(facts.publishedAt);
  const c = save.conflict;
  const who = c?.savedBy?.name?.trim();
  const when = timeLabel(c?.savedAt ?? null);
  const loaded = save.loaded;
  return (
    <>
      <ModalDialog
        open={c !== null}
        onClose={save.closeConflict}
        size="m"
        icon={<Icon name="triangle-alert" size={20} />}
        iconTone="warning"
        title="Сценарий сохранён другим автором"
        description={`${[
          "Сценарий сохранён",
          who ? `автором ${who}` : "",
          when ? `в ${when}` : "",
        ].filter(Boolean).join(" ")}, пока вы его правили. Ваши изменения не сохранены: скачайте их архивом или загрузите сохранённую версию.`}
        footerAlign="between"
        footer={(
          <>
            <Button variant="ghost" leadingIcon={<Icon name="download" />} onClick={() => void save.exportFile()}>Скачать мою версию</Button>
            <span>
              <Button variant="primary" leadingIcon={<Icon name="rotate-ccw" />} onClick={() => void save.loadSaved()}>Загрузить сохранённую версию</Button>
            </span>
          </>
        )}
      />

      <ModalDialog
        open={save.askClose}
        onClose={save.cancelClose}
        size="m"
        icon={<Icon name="circle-help" size={20} />}
        iconTone="info"
        title="Сохранить изменения в сценарии?"
        description={`${savedAt ? `Изменения после ${savedAt} не сохранены.` : "Изменения не сохранены."} Сохранить можно и с ошибками: сохранённое остаётся черновиком, участники получат его после «Опубликовать».`}
        footerAlign="between"
        footer={(
          <>
            <Button variant="ghost" onClick={() => void save.closeWithoutSaving()}>Не сохранять</Button>
            <span className="ou-stack ou-stack--row ou-stack--gap-2">
              <Button variant="secondary" onClick={save.cancelClose}>Отмена</Button>
              <Button variant="primary" leadingIcon={<Icon name="save" />} onClick={() => void save.saveAndClose()}>Сохранить</Button>
            </span>
          </>
        )}
      />

      <ModalDialog
        open={save.askRevert}
        onClose={save.closeRevert}
        size="m"
        icon={<Icon name="history" size={20} />}
        iconTone="warning"
        title="Вернуть опубликованную версию?"
        description={`Все изменения после публикации${publishedAt ? ` в ${publishedAt}` : ""}, сохранённые и несохранённые, будут отброшены. История правок останется: Ctrl+Z вернёт их, пока окно открыто.`}
        footer={(
          <>
            <Button variant="secondary" onClick={save.closeRevert}>Отмена</Button>
            <Button variant="destructive" leadingIcon={<Icon name="history" />} onClick={() => void save.revert()}>
              {publishedAt ? `Вернуть версию от ${publishedAt}` : "Вернуть опубликованную версию"}
            </Button>
          </>
        )}
      />

      <ModalDialog
        open={loaded?.ok === true}
        onClose={save.closeLoaded}
        size="m"
        icon={<Icon name="file-up" size={20} />}
        iconTone="warning"
        title="Заменить сценарий содержимым файла?"
        description={loaded?.ok ? `«${loaded.name}» · ${fileSummary(loaded.scenario)}` : undefined}
        footer={(
          <>
            <Button variant="secondary" onClick={save.closeLoaded}>Отмена</Button>
            <Button variant="primary" leadingIcon={<Icon name="replace" />} onClick={save.replaceWithFile}>Заменить</Button>
          </>
        )}
      >
        <div className="ou-stack ou-stack--gap-3">
          <Text variant="body-s">Всё, что сейчас в окне, заменится сценарием из файла; изображения и шрифты файла добавятся в галерею.</Text>
          <Text variant="body-s" tone="muted">
            Загруженное станет несохранёнными изменениями: участники получат его только после «Сохранить» и «Опубликовать». Вернуть прежний сценарий — Ctrl+Z.
          </Text>
        </div>
      </ModalDialog>

      <ModalDialog
        open={loaded?.ok === false}
        onClose={save.closeLoaded}
        size="m"
        icon={<Icon name="circle-x" size={20} />}
        iconTone="danger"
        title="Файл не загружен"
        description={loaded ? `«${loaded.name}»` : undefined}
        footer={(
          <>
            <Button variant="secondary" leadingIcon={<Icon name="upload" />} onClick={() => { save.closeLoaded(); onPickFile(); }}>Выбрать другой файл</Button>
            <Button variant="primary" onClick={save.closeLoaded}>Закрыть</Button>
          </>
        )}
      >
        <div className="ou-stack ou-stack--gap-3">
          {loaded && !loaded.ok && loaded.errors.map((err) => (
            <div key={err} className="ou-banner ou-banner--error ou-banner--sm">
              <span className="ou-banner__ico"><Icon name="circle-x" size={16} /></span>
              <div className="ou-banner__body">
                <div className="ou-banner__title">{err}</div>
                {err === OLD_FORMAT_REASON && (
                  <div className="ou-banner__desc">
                    Файл выгружен из прежней версии редактора, и прочитать его нельзя. Соберите сценарий заново или выберите файл, выгруженный из этого окна.
                  </div>
                )}
              </div>
            </div>
          ))}
          <Text variant="body-s" tone="muted">Сценарий в окне не изменился.</Text>
        </div>
      </ModalDialog>
    </>
  );
}
