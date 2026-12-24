/**
 * @module server/services/formula-render
 *
 * Рендер формулы в SVG (PRD-57 §4.2, FR-07).
 *
 * Решение владельца 2026-09-18 — вариант А, серверный пререндер: в SCORM-пакет уезжает
 * ТОЛЬКО картинка, ни библиотеки, ни шрифтов, ни таблицы стилей. Рантайм пакета при этом
 * не меняется вовсе, а паритет хостов выполняется по построению — оба показывают один и
 * тот же SVG.
 *
 * Движок — MathJax (`tex-svg`, Apache-2.0), и это выбор ФАКТА, а не вкуса: спека называла
 * основным кандидатом KaTeX, но KaTeX печатает HTML со своей таблицей стилей и своими
 * шрифтами, а не автономный SVG. Положить шрифты в каждый ZIP §4.2.1 уже отвергал.
 * MathJax отдаёт контуры букв прямо в разметке — файл самодостаточен.
 *
 * Размеры проставляются ЯВНО (FR-07): `html2canvas`, которым печатается PDF-отчёт, без
 * них рисует SVG непредсказуемо — известная слабость библиотеки.
 *
 * MathJax 4 (`@mathjax/src`). Its font is split into parts loaded on demand, so the output
 * became potentially asynchronous. The renderer stays SYNCHRONOUS on purpose: the asyncLoad
 * hook of node (`util/asyncLoad/node.js`) loads a part with `require`, MathJax then fetches a
 * missing glyph in place instead of throwing a retry error, and none of the callers (attempt
 * delivery, question save, workbook import, SCORM build) has to become async.
 *
 * Every module is taken from the CommonJS build through `createRequire`, in development (tsx,
 * ESM) and in production (esbuild bundle, CJS) alike. The font parts are loaded with `require`,
 * and they register themselves on the CommonJS copy of the font class: had the renderer been
 * imported as ESM, it would hold the OTHER copy, and the loaded glyphs would never reach it.
 */
import { createRequire } from "node:module";

type MathJaxModule = typeof import("@mathjax/src/js/mathjax.js");
type TexModule = typeof import("@mathjax/src/js/input/tex.js");
type SvgModule = typeof import("@mathjax/src/js/output/svg.js");
type AdaptorModule = typeof import("@mathjax/src/js/adaptors/liteAdaptor.js");
type HandlerModule = typeof import("@mathjax/src/js/handlers/html.js");

const load = createRequire(import.meta.url);

const { mathjax } = load("@mathjax/src/js/mathjax.js") as MathJaxModule;
const { TeX } = load("@mathjax/src/js/input/tex.js") as TexModule;
const { SVG } = load("@mathjax/src/js/output/svg.js") as SvgModule;
const { liteAdaptor } = load("@mathjax/src/js/adaptors/liteAdaptor.js") as AdaptorModule;
const { RegisterHTMLHandler } = load("@mathjax/src/js/handlers/html.js") as HandlerModule;
// Synchronous loading of the font parts (sets `mathjax.asyncLoad` to `require`).
load("@mathjax/src/js/util/asyncLoad/node.js");

/**
 * TeX extensions: exactly the list `AllPackages` gave in MathJax 3. Version 4 dropped that file,
 * and a narrower list would stop parsing formulas authors have already written (`\ce`,
 * `\cancel`, `\boldsymbol`...). Each entry is the extension's directory and its configuration.
 */
const TEX_PACKAGES: ReadonlyArray<readonly [string, string]> = [
  ["base", "Base"], ["action", "Action"], ["ams", "Ams"], ["amscd", "AmsCd"], ["bbox", "Bbox"],
  ["boldsymbol", "Boldsymbol"], ["braket", "Braket"], ["bussproofs", "Bussproofs"],
  ["cancel", "Cancel"], ["cases", "Cases"], ["centernot", "Centernot"], ["color", "Color"],
  ["colortbl", "Colortbl"], ["empheq", "Empheq"], ["enclose", "Enclose"], ["extpfeil", "Extpfeil"],
  ["gensymb", "Gensymb"], ["html", "Html"], ["mathtools", "Mathtools"], ["mhchem", "Mhchem"],
  ["newcommand", "Newcommand"], ["noerrors", "NoErrors"], ["noundefined", "NoUndefined"],
  ["upgreek", "Upgreek"], ["unicode", "Unicode"], ["verb", "Verb"],
  ["configmacros", "ConfigMacros"], ["tagformat", "TagFormat"], ["textcomp", "Textcomp"],
  ["textmacros", "TextMacros"],
];
for (const [dir, name] of TEX_PACKAGES) {
  load(`@mathjax/src/js/input/tex/${dir}/${name}Configuration.js`);
}

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

/**
 * Документ MathJax создаётся ОДИН раз: разбор пакетов TeX стоит десятки миллисекунд, а
 * формулы приходят пачками — по одной на каждое вхождение в каждом вопросе теста.
 */
// MathJax 4 breaks an inline formula into SEVERAL `<svg>` siblings, one per line-break point, so
// that the browser may wrap it. A formula here is one picture with one size: the package, the
// stored copy in the question and the PDF report all take it whole.
const svgOutput = new SVG({ fontCache: "local", linebreaks: { inline: false } });

// The arrows of `\ce{...}` (mhchem) live in a font extension of their own since MathJax 4; without
// it every reaction arrow is drawn as an empty box.
const { MathJaxMhchemFontExtension } = load("@mathjax/mathjax-mhchem-font-extension/js/svg.js") as
  typeof import("@mathjax/mathjax-mhchem-font-extension/js/svg.js");
svgOutput.addExtension(MathJaxMhchemFontExtension);

const document = mathjax.document("", {
  InputJax: new TeX({ packages: TEX_PACKAGES.map(([dir]) => dir) }),
  OutputJax: svgOutput,
});

/** Результат рендера одной формулы. */
export interface RenderedFormula {
  /** Готовый SVG или пустая строка, если запись не разобралась. */
  svg: string;
  /** Ширина и высота в пикселях — для явных размеров и для раскладки. */
  width: number;
  height: number;
  /** Текстовая альтернатива: исходная запись (FR-09). */
  alt: string;
  /** Текст ошибки разбора — его видит АВТОР в редакторе, но не участник (FR-10). */
  error?: string;
}

/** `1.234ex` → пиксели. Базовая высота строки MathJax — 8 пикселей на `ex`. */
const EX_IN_PX = 8;

/**
 * Отрисовать одну формулу.
 *
 * @param latex Запись в нотации LaTeX, как её набрал автор (без ограждения `$$`).
 * @param options `display` — выключная формула (своя строка), иначе строчная.
 */
export function renderFormula(latex: string, options: { display?: boolean } = {}): RenderedFormula {
  const source = typeof latex === "string" ? latex.trim() : "";
  if (source === "") {
    return { svg: "", width: 0, height: 0, alt: "", error: "Пустая запись формулы" };
  }
  try {
    const node = document.convert(source, { display: options.display === true });
    const svg = adaptor.innerHTML(node);
    // MathJax сообщает об ошибке разбора внутри самой разметки — заголовком `merror`.
    if (svg.indexOf("data-mjx-error") !== -1 || svg.indexOf("merror") !== -1) {
      return { svg: "", width: 0, height: 0, alt: source, error: "Запись формулы не разобрана" };
    }
    const width = exToPx(svg, /width="([\d.]+)ex"/);
    const height = exToPx(svg, /height="([\d.]+)ex"/);
    return { svg: withExplicitSize(svg, width, height, source), width, height, alt: source };
  } catch (error) {
    return { svg: "", width: 0, height: 0, alt: source, error: (error as Error).message };
  }
}

/** Прочитать размер из разметки MathJax и перевести в пиксели. */
function exToPx(svg: string, pattern: RegExp): number {
  const found = pattern.exec(svg);
  return found ? Math.round(Number(found[1]) * EX_IN_PX) : 0;
}

/**
 * Проставить явные размеры и альтернативу.
 *
 * Размеры в `ex` заменяются пикселями: `html2canvas` считает `ex` от шрифта страницы,
 * которого в его собственном контексте нет, и формула в PDF-отчёте выходит то крошечной,
 * то на полстраницы.
 */
function withExplicitSize(svg: string, width: number, height: number, alt: string): string {
  return svg
    .replace(/width="[\d.]+ex"/, `width="${width}"`)
    .replace(/height="[\d.]+ex"/, `height="${height}"`)
    .replace("<svg", `<svg role="img" aria-label="${alt.replace(/"/g, "&quot;")}"`);
}
