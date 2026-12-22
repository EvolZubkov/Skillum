/**
 * @module client/features/sim-editor/inspector/console-place-panel
 *
 * The properties of a console place (stage К2, PLAN_sim_console_k2.md, task 9; card 17.15). «Основное»: the console,
 * «Место и размер», «Принимает ввод», «Скрыто», «Принадлежит элементу». «Описание консоли»: the place has no reactions
 * of its own — the prompt, the banner, the look, the commands and the graph of modes live in the description, common to
 * every scene — with «Открыть описание» and «Открыть граф».
 */
import { Accordion, AccordionItem, Button, FormField, Select, Switch, Text } from "@skillum/ui-kit";
import type { Box, ConsolePlacement, Scenario, Scene } from "@shared/sim/contract";
import { setConsolePlace, setPlaceConsole } from "../document/consoles";
import { isSceneShot, setFrame, setHidden } from "../document/objects";
import { Icon } from "../window/icons";
import { FrameFields } from "./fields";

/** The description under «Принимает ввод». */
export const CONSOLE_EDITABLE_DESC = "Выключено — консоль только показывает экран: здесь участник смотрит, вводит на другой сцене";
/** The description under «Скрыто». */
export const CONSOLE_HIDDEN_DESC = "Изначально не видно: показывает реакция «Показать»";
/** The option of «Принадлежит элементу» for a place of the scene itself. */
export const CONSOLE_OWN_PLACE = "Нет — лежит на сцене";
/** The text of «Описание консоли». */
export const CONSOLE_DEF_TEXT = "Приглашение, приветствие, вид, команды и граф режимов — в описании консоли, общем для всех сцен. Своих реакций у места нет: что делает команда, задаёт граф";
/** The caption under the panel. */
export const CONSOLE_PLACE_CAPTION = "Клик по консоли в прогоне ставит в неё фокус, как в поле. Tab в консоли — дополнение, Shift+Tab — шаг обхода назад";

/** Applies one edit of the document. */
type Apply = (label: string, run: (s: Scenario) => Scenario | null, merge?: string) => void;

/** Props of {@link ConsolePlacePanel}. */
export interface ConsolePlacePanelProps {
  scenario: Scenario;
  device: string;
  scene: Scene;
  place: ConsolePlacement;
  apply: Apply;
  /** «Открыть описание»: the console in the tree. */
  onOpenDef: () => void;
  /** «Открыть граф»: the graph of the console in the «Сцена» view. */
  onOpenGraph: () => void;
}

/**
 * The properties of a console place.
 *
 * @param p - The place and what edits it.
 * @returns The panel.
 */
export function ConsolePlacePanel(p: ConsolePlacePanelProps) {
  const { scenario: s, device: d, scene, place } = p;
  const sc = scene.id;
  const id = place.console;
  const ref = { kind: "console" as const, id };
  // A scene holds a console at most once: the others on it are not offered.
  const taken = new Set((scene.consoles ?? []).map((c) => c.console).filter((c) => c !== id));
  const consoles = (s.consoles ?? []).filter((c) => !taken.has(c.id)).map((c) => ({ value: c.id, label: c.title ?? c.id }));
  const elements = (scene.elements ?? []).filter((e) => !isSceneShot(scene, e.id));
  const box: Box = { x: place.x, y: place.y, w: place.w, h: place.h };
  return (
    <>
      <Accordion key={`${sc}/${id}`} variant="plain" type="multiple" defaultValue={["basics", "def"]}>
        <AccordionItem value="basics" title="Основное">
          <div className="ou-formgroup ou-formgroup--one">
            <FormField label="Консоль">
              <Select
                size="s"
                fullWidth
                aria-label="Консоль"
                value={id}
                options={consoles}
                onChange={(v) => p.apply("Изменить консоль места", (x) => setPlaceConsole(x, d, sc, id, v))}
              />
            </FormField>
            <FormField label="Место и размер">
              <FrameFields box={box} onCommit={(b) => p.apply("Изменить место и размер", (x) => setFrame(x, d, sc, ref, b))} />
            </FormField>
            <Switch
              size="s"
              label="Принимает ввод"
              description={CONSOLE_EDITABLE_DESC}
              checked={place.editable !== false}
              onChange={(e) => p.apply("Изменить «Принимает ввод»", (x) => setConsolePlace(x, d, sc, id, { editable: e.target.checked ? undefined : false }))}
            />
            <Switch
              size="s"
              label="Скрыто"
              description={CONSOLE_HIDDEN_DESC}
              checked={place.hidden === true}
              onChange={(e) => p.apply("Скрыть или показать", (x) => setHidden(x, d, sc, [ref], e.target.checked))}
            />
            <FormField label="Принадлежит элементу">
              <Select
                size="s"
                fullWidth
                aria-label="Принадлежит элементу"
                value={place.element ?? ""}
                options={[{ value: "", label: CONSOLE_OWN_PLACE }, ...elements.map((e) => ({ value: e.id, label: e.id }))]}
                onChange={(v) => p.apply(v ? "Привязать к элементу" : "Отвязать от элемента", (x) => setConsolePlace(x, d, sc, id, { element: v || undefined }))}
              />
            </FormField>
          </div>
        </AccordionItem>
        <AccordionItem value="def" title="Описание консоли">
          <div className="ou-stack ou-stack--gap-2">
            <Text variant="body-s">{CONSOLE_DEF_TEXT}</Text>
            <div className="ou-stack ou-stack--row ou-stack--gap-2">
              <Button variant="ghost" size="s" leadingIcon={<Icon name="arrow-right" />} onClick={p.onOpenDef}>Открыть описание</Button>
              <Button variant="ghost" size="s" leadingIcon={<Icon name="workflow" />} onClick={p.onOpenGraph}>Открыть граф</Button>
            </div>
          </div>
        </AccordionItem>
      </Accordion>
      <Text variant="caption" tone="muted">{CONSOLE_PLACE_CAPTION}</Text>
    </>
  );
}
