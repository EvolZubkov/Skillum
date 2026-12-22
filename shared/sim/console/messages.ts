/**
 * @module shared/sim/console/messages
 *
 * The player's own console messages in the scenario's language (`meta.language`): command not found, unknown
 * flag, missing value and the like, plus the words of usage. A scenario never stores these: they are the player's,
 * like a shell's. Russian is the default; a language the player does not know falls back to it.
 *
 * Pure and framework-free.
 */

/** The languages of the player's console messages. */
export type ConsoleLanguage = "ru" | "en";

/** The keys of the messages. */
export type ConsoleTextKey =
  | "unknown"
  | "unavailable"
  | "unknownFlag"
  | "flagNoValue"
  | "flagNeedsValue"
  | "flagRequired"
  | "argRequired"
  | "badChoice"
  | "ruleFailed"
  | "patternFailed"
  | "conflict"
  | "usage"
  | "valueWord";

const TEXTS: Record<ConsoleLanguage, Record<ConsoleTextKey, string>> = {
  ru: {
    unknown: "{word}: команда не найдена",
    unavailable: "{command}: команда недоступна в этом режиме",
    unknownFlag: "{command}: неизвестный флаг {flag}",
    flagNoValue: "{command}: флаг {flag} не принимает значение",
    flagNeedsValue: "{command}: флагу {flag} нужно значение",
    flagRequired: "{command}: не указан обязательный флаг {flag}",
    argRequired: "{command}: не указан обязательный аргумент {arg}",
    badChoice: "{command}: недопустимое значение «{value}» флага {flag}; допустимо: {choices}",
    ruleFailed: "{command}: значение «{value}» ({what}) не подходит по правилу",
    patternFailed: "{command}: строка не подходит по правилу",
    conflict: "{command}: флаги {a} и {b} нельзя указывать вместе",
    usage: "Использование",
    valueWord: "значение",
  },
  en: {
    unknown: "{word}: command not found",
    unavailable: "{command}: command not available in this mode",
    unknownFlag: "{command}: unknown flag {flag}",
    flagNoValue: "{command}: flag {flag} takes no value",
    flagNeedsValue: "{command}: flag {flag} needs a value",
    flagRequired: "{command}: missing required flag {flag}",
    argRequired: "{command}: missing required argument {arg}",
    badChoice: "{command}: invalid value '{value}' of flag {flag}; allowed: {choices}",
    ruleFailed: "{command}: value '{value}' ({what}) does not match the rule",
    patternFailed: "{command}: the line does not match the rule",
    conflict: "{command}: flags {a} and {b} cannot be used together",
    usage: "Usage",
    valueWord: "value",
  },
};

/**
 * The language of the player's messages for a scenario's `meta.language`: `en`, `en-US` and the like give
 * English, anything else Russian.
 *
 * @param language - The scenario's language tag.
 * @returns The language of the messages.
 */
export function consoleLanguage(language: string | undefined): ConsoleLanguage {
  return /^en\b/i.test(language ?? "") ? "en" : "ru";
}

/**
 * A message with its placeholders `{name}` filled in.
 *
 * @param lang - The language.
 * @param key - The message.
 * @param vars - The values of the placeholders.
 * @returns The text.
 */
export function consoleText(lang: ConsoleLanguage, key: ConsoleTextKey, vars: Record<string, string>): string {
  return (TEXTS[lang] ?? TEXTS.ru)[key].replace(/\{(\w+)\}/g, (all, name: string) => vars[name] ?? all);
}
