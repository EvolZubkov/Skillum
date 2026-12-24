/**
 * @module features/sim-editor/reactions/condition-rows
 * @description The condition of a reaction branch as rows of DS fields (decision Э4-4; cards 6.2–6.4, 6.6–6.8;
 * decisions 32, 33, variant «В» of 2026-10-18): every row — the «не» switch, «Что проверяем» and the parameters of its
 * kind; between two rows «и» or «или», «и» binds tighter. «и / или» adds a row at the end; until its kind is chosen the
 * row is the window's own and the document does not change. A branch whose condition the author emptied keeps one
 * empty row «Что проверяем» (a new branch «Добавить условие», card 6.4).
 *
 * The rows are written through `rowsOf` / `whenOf` of `document/conditions`; every change is one named edit.
 *
 * At a console command (stage К2, task 6; card 17.9) «Что проверяем» offers the flag, the value of an argument, the
 * line, the mode of the console, the value of a field and of a system attribute; in a branch of the answer to a prompt
 * (card 17.13) — «Совпадает с правилом» and «Ответ пустой».
 */
import { useState } from "react";
import { Button, Combobox, IconButton, SegmentedControl, Select, Switch } from "@skillum/ui-kit";
import type { ConditionAtom, ReactionWhen, Scenario, Scene } from "@shared/sim/contract";
import { EMPTY_WHEN, rowsOf, whenOf, type ConditionRow, type RowJoin } from "../document/conditions";
import { commandAt, consoleOf, isAttribute } from "../document/consoles";
import { flagName, patternError } from "../console/console-model";
import { CommitInput } from "../inspector/fields";
import { Icon } from "../window/icons";
import {
  atomKind, atomKinds, fieldAtom, newAtom, sceneObjects, valueParams, type AtomKind, type CondPlace, type ConsoleCmdRef,
} from "./reactions-model";
import { RuleSetEditor } from "./rule-set-editor";

/** Props of {@link ConditionRows}. */
export interface ConditionRowsProps {
  scenario: Scenario;
  /** The scene of the event; a console command has none. */
  scene?: Scene;
  /** Where the condition stands; a scene event by default. */
  place?: CondPlace;
  /** The console command of the condition: its flags and arguments. */
  cmd?: ConsoleCmdRef;
  /** The field of the event of entering a value: the kinds over the value are offered (card 6.7). */
  commitField?: string;
  when: ReactionWhen | undefined;
  /**
   * A changed condition: `label` names the edit, `merge` joins typing in a row into one edit.
   *
   * @param when - The condition; no rows left — the emptied one.
   */
  onChange: (when: ReactionWhen, label: string, merge?: string) => void;
}

/** A label of «Что проверяем»: the icon and the hint show in the list, the trigger shows the title alone. */
function KindLabel(p: { icon: string; title: string; meta: string }) {
  return (
    <span className="tb-simed-kindopt">
      <span className="tb-simed-kindopt__ico"><Icon name={p.icon} size={16} /></span>
      <span className="tb-simed-kindopt__title">{p.title}</span>
      {p.meta && <span className="tb-simed-kindopt__meta">{p.meta}</span>}
    </span>
  );
}

/**
 * The parameters of a row by its kind; the goal checks use it too (card 8.4), without a scene.
 *
 * @param p - The condition and what applies a change.
 * @returns The fields.
 */
export function RowParams(p: {
  scenario: Scenario; scene?: Scene; atom: ConditionAtom; onAtom: (a: ConditionAtom, label: string, merge?: string) => void; mergeKey: string;
  /** A console command: «Значение поля» lists the fields with a place, «Значение атрибута» the attributes. */
  cmd?: ConsoleCmdRef;
}) {
  const { scenario: s, atom: a } = p;
  const attr = p.cmd && "field" in a ? isAttribute(s, a.field) : undefined;
  const fields = (s.fields ?? []).filter((f) => attr === undefined || isAttribute(s, f.id) === attr);
  const fieldOptions = fields.map((f) => ({ value: f.id, label: f.title ?? f.id }));
  const c = p.cmd && consoleOf(s, p.cmd.console);
  const command = c && p.cmd?.command !== undefined ? commandAt(c, p.cmd.command) : undefined;
  if ("flag" in a) {
    return (
      <Select
        size="s"
        fullWidth
        aria-label="Флаг"
        value={a.flag}
        options={(command?.flags ?? []).map((f) => ({ value: f.id, label: flagName(f) }))}
        onChange={(v) => p.onAtom({ flag: v }, "Изменить условие")}
      />
    );
  }
  if ("arg" in a) {
    return (
      <>
        <Select
          size="s"
          fullWidth
          aria-label="Аргумент"
          value={a.arg}
          options={valueParams(command)}
          onChange={(v) => p.onAtom({ arg: v, check: a.check }, "Изменить условие")}
        />
        <RuleSetEditor value={a.check} onChange={(check) => p.onAtom({ arg: a.arg, check }, "Изменить правила условия", p.mergeKey)} />
      </>
    );
  }
  if ("line" in a) {
    return (
      <div className="tb-simed-mono">
        <CommitInput
          value={a.line}
          label="Выражение"
          placeholder="регулярное выражение над всей строкой"
          onCommit={(v) => {
            const err = patternError(v);
            if (err) return err;
            p.onAtom({ line: v }, "Изменить условие");
            return null;
          }}
        />
      </div>
    );
  }
  if ("mode" in a) {
    const host = consoleOf(s, a.console);
    return (
      <Select
        size="s"
        fullWidth
        aria-label="Режим консоли"
        value={a.mode}
        options={(host?.modes ?? []).map((m) => ({ value: m.id, label: m.title }))}
        onChange={(v) => p.onAtom({ console: a.console, mode: v }, "Изменить условие")}
      />
    );
  }
  if ("filled" in a || "empty" in a) {
    const list = "filled" in a ? a.filled : a.empty;
    return (
      <Combobox
        size="s"
        fullWidth
        multiple
        aria-label="Поля"
        placeholder="Выберите поля"
        options={fieldOptions}
        values={list}
        onValuesChange={(vs) => p.onAtom("filled" in a ? { filled: vs } : { empty: vs }, "Изменить условие")}
      />
    );
  }
  if ("field" in a) {
    const f = fields.find((x) => x.id === a.field);
    const pick = (
      <Select
        size="s"
        fullWidth
        aria-label="Поле"
        value={a.field}
        options={fieldOptions}
        onChange={(id) => { const nf = fields.find((x) => x.id === id); if (nf) p.onAtom(fieldAtom(nf), "Изменить условие"); }}
      />
    );
    if (f?.kind === "choice" && "is" in a) {
      return (
        <>
          {pick}
          <Select
            size="s"
            fullWidth
            aria-label="Вариант"
            value={String(a.is)}
            options={(f.options ?? []).map((o) => ({ value: o.value, label: o.label }))}
            onChange={(v) => p.onAtom({ field: a.field, is: v }, "Изменить условие")}
          />
        </>
      );
    }
    if (f?.kind === "check" && "is" in a) {
      return (
        <>
          {pick}
          <SegmentedControl
            size="s"
            aria-label="Флажок"
            value={a.is === false ? "no" : "yes"}
            items={[{ value: "yes", label: "да" }, { value: "no", label: "нет" }]}
            onChange={(v: string) => p.onAtom({ field: a.field, is: v === "yes" }, "Изменить условие")}
          />
        </>
      );
    }
    return (
      <>
        {pick}
        {"check" in a && <RuleSetEditor value={a.check} onChange={(check) => p.onAtom({ field: a.field, check }, "Изменить правила условия", p.mergeKey)} />}
      </>
    );
  }
  if (("visible" in a || "hidden" in a) && p.scene) {
    const target = "visible" in a ? a.visible : a.hidden;
    return (
      <Select
        size="s"
        fullWidth
        aria-label="Элемент"
        value={target}
        options={sceneObjects(s, p.scene!)}
        onChange={(v) => p.onAtom("visible" in a ? { visible: v } : { hidden: v }, "Изменить условие")}
      />
    );
  }
  if ("operation" in a) {
    return (
      <Select
        size="s"
        fullWidth
        aria-label="Операция"
        value={a.operation}
        options={(s.operations ?? []).map((o) => ({ value: o.id, label: o.title }))}
        onChange={(v) => p.onAtom({ operation: v, done: a.done }, "Изменить условие")}
      />
    );
  }
  if ("matches" in a) {
    return <RuleSetEditor value={a.matches} onChange={(matches) => p.onAtom({ matches }, "Изменить правила условия", p.mergeKey)} />;
  }
  return null;
}

/** The rows of a condition. */
export function ConditionRows(p: ConditionRowsProps) {
  const rows = rowsOf(p.when);
  // «и / или» adds a row the window keeps until its kind is chosen.
  const [extra, setExtra] = useState(false);
  const commit = p.commitField !== undefined;
  const place = p.place ?? "scene";
  const attrOf = p.cmd ? (id: string) => isAttribute(p.scenario, id) : undefined;
  const write = (next: ConditionRow[], label: string, merge?: string) => p.onChange(whenOf(next) ?? EMPTY_WHEN, label, merge);
  const setRow = (i: number, row: ConditionRow, label: string, merge?: string) => write(rows.map((r, j) => (j === i ? row : r)), label, merge);
  const kindSelect = (cur: AtomKind | undefined, onKind: (k: AtomKind) => void) => (
    <Select
      size="s"
      fullWidth
      aria-label="Что проверяем"
      placeholder="Что проверяем"
      value={cur}
      options={atomKinds(commit, cur, place).map((k) => ({
        value: k.kind,
        label: <KindLabel icon={k.icon} title={k.title} meta={k.meta} />,
        disabled: !newAtom(p.scenario, p.scene, k.kind, p.commitField, p.cmd) && k.kind !== cur,
      }))}
      onChange={(v) => onKind(v as AtomKind)}
    />
  );
  const empty = rows.length === 0;
  const shown: (ConditionRow | null)[] = [...rows, ...(empty || extra ? [null] : [])];
  return (
    <div className="ou-stack ou-stack--gap-1 ou-stack--full">
      <div className="tb-simed-sw__terms">
        {shown.map((r, i) => (
          <div key={i} className="tb-simed-sw__rowwrap">
            {i > 0 && (
              <div className="tb-simed-sw__join">
                <Select
                  size="s"
                  aria-label="И или или"
                  value={r ? r.join : "and"}
                  options={[{ value: "and", label: "и" }, { value: "or", label: "или" }]}
                  disabled={!r}
                  onChange={(v) => { if (r) setRow(i, { ...r, join: v as RowJoin }, "Изменить условие"); }}
                />
              </div>
            )}
            <div className="tb-simed-sw__row">
              <div className="tb-simed-sw__rowhead">
                <Switch
                  size="s"
                  label="не"
                  aria-label="Не"
                  className="tb-simed-sw__neg"
                  checked={r?.not ?? false}
                  disabled={!r}
                  onChange={(e) => { if (r) setRow(i, { ...r, not: e.target.checked }, "Изменить условие"); }}
                />
                <div className="tb-simed-sw__kind">
                  {kindSelect(r ? atomKind(r.atom, attrOf) : undefined, (k) => {
                    const atom = newAtom(p.scenario, p.scene, k, p.commitField, p.cmd);
                    if (!atom) return;
                    if (r) { setRow(i, { ...r, atom }, "Изменить условие"); return; }
                    setExtra(false);
                    write([...rows, { atom, not: false, join: "and" }], "Добавить условие");
                  })}
                </div>
                <IconButton
                  icon={<Icon name="x" size={14} />}
                  aria-label="Убрать из условия"
                  title="Убрать из условия"
                  size="xs"
                  disabled={!r && empty}
                  onClick={() => { if (r) write(rows.filter((_, j) => j !== i), "Убрать из условия"); else setExtra(false); }}
                />
              </div>
              {r && (
                <div className="tb-simed-sw__params">
                  <RowParams
                    scenario={p.scenario}
                    scene={p.scene}
                    cmd={p.cmd}
                    atom={r.atom}
                    mergeKey={`cond-row:${i}`}
                    onAtom={(atom, label, merge) => setRow(i, { ...r, atom }, label, merge)}
                  />
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} disabled={empty || extra} onClick={() => setExtra(true)}>и / или</Button>
      </div>
    </div>
  );
}
