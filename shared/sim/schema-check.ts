/**
 * @module shared/sim/schema-check
 *
 * A checker of `docs/specs/sim-scenario/scenario.schema.json` in the words an author reads.
 *
 * The schema is the single source of the file's SHAPE: which fields exist, their types, ranges
 * and patterns. Checking against the schema itself — not against a hand copy of it — keeps the
 * import checks from drifting off the format: a field the schema adds is accepted the same day, a
 * field it does not know is an error («неизвестное поле — ошибка», exchange-format.md, section 12).
 *
 * Only the keywords the scenario schema uses are implemented (draft 2020-12 subset): `$ref` into
 * `$defs`, `type`, `const`, `enum`, `pattern`, `minLength`, `maxLength`, `minimum`, `maximum`,
 * `exclusiveMinimum`, `items`, `prefixItems`, `minItems`, `maxItems`, `required`, `properties`,
 * `additionalProperties`, `propertyNames`, `oneOf`, `anyOf`, `allOf`, `not`, `if` / `then` /
 * `else`. `format` and annotations are ignored. A keyword outside the subset is a programming
 * error and throws, so the checker can never silently accept what it does not understand.
 *
 * Messages name the place by a path of ids (`variants › monitor › scenes › list › zones ›
 * list-create`), and the rules the schema expresses with `if` / `not` carry their own sentences.
 * A list named in `optionalItems` may be empty: the caller's model check names that case in its
 * own words (a new scenario without scenes and goal checks, plan Э2, task 1).
 * Written by hand: no validator dependency (the owner's rule on external dependencies).
 *
 * Pure and framework-free.
 */

/** A JSON Schema node. */
export type SchemaNode = Record<string, unknown> | boolean;

/** A schema document with `$defs`. */
export interface SchemaDoc {
  $defs?: Record<string, SchemaNode>;
  [key: string]: unknown;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

const KNOWN = new Set([
  "$schema", "$id", "$ref", "$defs", "title", "description", "format",
  "type", "const", "enum", "pattern", "minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum",
  "items", "prefixItems", "minItems", "maxItems", "required", "properties", "additionalProperties",
  "propertyNames", "oneOf", "anyOf", "allOf", "not", "if", "then", "else",
]);

const TYPE_NAMES: Record<string, string> = {
  object: "объект",
  array: "список",
  string: "строка",
  integer: "целое число",
  number: "число",
  boolean: "true или false",
  null: "null",
};

/** Messages of the rules a schema states with `if` / `not`, keyed `<def>/allOf/<n>`. */
export type RuleMessages = Record<string, string>;

/** Messages of a failed `pattern`, keyed by the `$defs` name the pattern belongs to. */
export type PatternMessages = Record<string, string>;

/** Options of {@link checkSchema}. */
export interface SchemaCheckOptions {
  rules?: RuleMessages;
  patterns?: PatternMessages;
  /**
   * Lists whose `minItems` is not checked when they are EMPTY, keyed `<def>.<property>` (`variant.scenes`,
   * `goal.checks`; the root of the document is `scenario`); a non-empty list is checked as usual.
   */
  optionalItems?: readonly string[];
}

interface Ctx {
  doc: SchemaDoc;
  rules: RuleMessages;
  patterns: PatternMessages;
  optionalItems: ReadonlySet<string>;
}

/** A path segment: a property name, or an array item named by its `id` when it has one. */
type Seg = string;

/**
 * Check a value against a schema.
 *
 * @param value The parsed document.
 * @param doc The schema document; its root is the schema of the value.
 * @param options Sentences of the conditional rules and of patterns.
 * @returns The problems, each prefixed by the place; empty — the value fits the schema.
 */
export function checkSchema(value: unknown, doc: SchemaDoc, options: SchemaCheckOptions = {}): string[] {
  const ctx: Ctx = {
    doc, rules: options.rules ?? {}, patterns: options.patterns ?? {}, optionalItems: new Set(options.optionalItems ?? []),
  };
  return check(value, doc as SchemaNode, [], ctx, "").map(render);
}

interface Problem {
  path: Seg[];
  text: string;
}

function render(p: Problem): string {
  return p.path.length ? `${p.path.join(" › ")}: ${p.text}` : p.text;
}

function resolve(ref: string, ctx: Ctx): { node: SchemaNode; def: string } {
  const m = /^#\/\$defs\/(.+)$/.exec(ref);
  const node = m ? ctx.doc.$defs?.[m[1]] : undefined;
  if (!m || node === undefined) throw new Error(`schema-check: unresolved $ref ${ref}`);
  return { node, def: m[1] };
}

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

function typeFits(v: unknown, type: string): boolean {
  const actual = typeOf(v);
  return actual === type || (type === "number" && actual === "integer");
}

function show(v: unknown): string {
  return typeof v === "string" ? `«${v}»` : JSON.stringify(v);
}

function itemSeg(item: unknown, index: number): Seg {
  return isObj(item) && typeof item.id === "string" && item.id ? item.id : `[${index + 1}]`;
}

/** Check one node; `def` is the name of the nearest `$defs` entry, for messages. */
function check(value: unknown, node: SchemaNode, path: Seg[], ctx: Ctx, def: string): Problem[] {
  if (node === true) return [];
  if (node === false) return [{ path, text: "это значение здесь не допускается" }];
  for (const key of Object.keys(node)) {
    if (!KNOWN.has(key)) throw new Error(`schema-check: unsupported keyword ${key}`);
  }
  if (typeof node.$ref === "string") {
    const target = resolve(node.$ref, ctx);
    return check(value, target.node, path, ctx, target.def);
  }

  const out: Problem[] = [];
  const at = (text: string) => out.push({ path, text });

  if (node.type !== undefined) {
    const types = Array.isArray(node.type) ? (node.type as string[]) : [node.type as string];
    if (!types.some((t) => typeFits(value, t))) {
      at(`ожидается ${types.map((t) => TYPE_NAMES[t] ?? t).join(" или ")}`);
      return out;
    }
  }
  if ("const" in node && JSON.stringify(value) !== JSON.stringify(node.const)) {
    at(`значение ${show(value)} недопустимо, ожидается ${show(node.const)}`);
    return out;
  }
  if (Array.isArray(node.enum) && !node.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) {
    at(`значение ${show(value)} недопустимо, допустимы: ${node.enum.map(show).join(", ")}`);
    return out;
  }

  if (typeof value === "string") {
    if (typeof node.pattern === "string" && !new RegExp(node.pattern, "u").test(value)) {
      at(ctx.patterns[def] ? `${show(value)} — ${ctx.patterns[def]}` : `значение ${show(value)} не по шаблону`);
    }
    if (typeof node.minLength === "number" && [...value].length < node.minLength) {
      at(node.minLength === 1 ? "пустое значение" : `короче ${node.minLength} знаков`);
    }
    if (typeof node.maxLength === "number" && [...value].length > node.maxLength) at(`длиннее ${node.maxLength} знаков`);
  }

  if (typeof value === "number") {
    if (typeof node.minimum === "number" && value < node.minimum) at(`${show(value)} меньше ${node.minimum}`);
    if (typeof node.exclusiveMinimum === "number" && value <= node.exclusiveMinimum) at(`${show(value)} должно быть больше ${node.exclusiveMinimum}`);
    if (typeof node.maximum === "number" && value > node.maximum) at(`${show(value)} больше ${node.maximum}`);
  }

  if (Array.isArray(value)) {
    if (typeof node.minItems === "number" && value.length < node.minItems) at(`нужно не меньше ${node.minItems}, сейчас ${value.length}`);
    if (typeof node.maxItems === "number" && value.length > node.maxItems) at(`допустимо не больше ${node.maxItems}, сейчас ${value.length}`);
    const prefix = Array.isArray(node.prefixItems) ? (node.prefixItems as SchemaNode[]) : [];
    value.forEach((item, i) => {
      const sub = i < prefix.length ? prefix[i] : (node.items as SchemaNode | undefined);
      if (sub !== undefined) out.push(...check(item, sub, [...path, itemSeg(item, i)], ctx, def));
    });
  }

  if (isObj(value)) {
    const props = isObj(node.properties) ? (node.properties as Record<string, SchemaNode>) : {};
    for (const key of Array.isArray(node.required) ? (node.required as string[]) : []) {
      if (!(key in value)) at(`нет обязательного поля «${key}»`);
    }
    for (const [key, item] of Object.entries(value)) {
      if (key in props) {
        // An empty list the caller checks itself: nothing inside to check, and no `minItems`.
        if (Array.isArray(item) && item.length === 0 && ctx.optionalItems.has(`${def || "scenario"}.${key}`)) continue;
        out.push(...check(item, props[key], [...path, key], ctx, def));
      } else if (node.additionalProperties === false) {
        at(`поле «${key}» не описано форматом`);
      } else if (isObj(node.additionalProperties)) {
        out.push(...check(item, node.additionalProperties as SchemaNode, [...path, key], ctx, def));
      }
      if (node.propertyNames !== undefined) {
        const bad = check(key, node.propertyNames as SchemaNode, path, ctx, def);
        if (bad.length) at(`имя «${key}» — ${bad[0].text}`);
      }
    }
  }

  if (Array.isArray(node.allOf)) {
    (node.allOf as SchemaNode[]).forEach((sub, i) => {
      const bad = check(value, sub, path, ctx, def);
      if (!bad.length) return;
      const rule = ctx.rules[`${def}/allOf/${i}`];
      if (rule) at(rule);
      else out.push(...bad);
    });
  }
  if (node.if !== undefined) {
    const holds = check(value, node.if as SchemaNode, path, ctx, def).length === 0;
    const branch = holds ? node.then : node.else;
    if (branch !== undefined) out.push(...check(value, branch as SchemaNode, path, ctx, def));
  }
  if (node.not !== undefined && check(value, node.not as SchemaNode, path, ctx, def).length === 0) {
    at("недопустимое сочетание полей");
  }
  if (Array.isArray(node.anyOf)) {
    const branches = (node.anyOf as SchemaNode[]).map((sub) => check(value, sub, path, ctx, def));
    if (!branches.some((b) => b.length === 0)) out.push(...closest(branches));
  }
  if (Array.isArray(node.oneOf)) {
    // Branches of the scenario schema exclude one another by their keys, so «at least one fits»
    // is enough; when none fits, the branch with the fewest problems is the one the author meant.
    const branches = (node.oneOf as SchemaNode[]).map((sub) => check(value, sub, path, ctx, def));
    if (!branches.some((b) => b.length === 0)) out.push(...closest(branches));
  }
  return out;
}

/** The problems of the branch the value was most likely meant for. */
function closest(branches: Problem[][]): Problem[] {
  let best = branches[0];
  for (const b of branches) if (depth(b) > depth(best) || (depth(b) === depth(best) && b.length < best.length)) best = b;
  return best;
}

/** How deep into the value the branch's first problem is: a deeper one matched more of it. */
function depth(problems: Problem[]): number {
  return Math.max(...problems.map((p) => p.path.length));
}
