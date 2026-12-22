/**
 * @module features/sim-editor/reactions/rule-set-editor
 * @description The rules of a condition row «Значение поля» of a text field and «Совпадает с правилом» (cards 6.6,
 * 6.7): the rule block of PRD-57 (decision Э4-5) over a rule set of the document. The block keeps its own draft while
 * the author types; the draft follows the document when the rules change from outside (undo, another row). A condition
 * neither answers nor credits, so the block speaks of a value (owner, 2026-12-23): «Значение — это», «Условие выполнено,
 * если подходит», «Проверить значение».
 */
import { useEffect, useRef, useState } from "react";
import type { AnswerRuleSet } from "@shared/answer-check";
import { AnswerRulesBlock, createDraft, toCorrectJson, type AnswerRulesDraft } from "@/features/questions/answer-rules/answer-rules-block";

/** Props of {@link RuleSetEditor}. */
export interface RuleSetEditorProps {
  value: AnswerRuleSet;
  /** A changed rule set; typing on in the block is one edit (the caller merges it). */
  onChange: (set: AnswerRuleSet) => void;
}

/** The rule block of a condition row. */
export function RuleSetEditor(p: RuleSetEditorProps) {
  const [draft, setDraft] = useState<AnswerRulesDraft>(() => createDraft(p.value));
  const last = useRef(JSON.stringify(p.value));
  useEffect(() => {
    const now = JSON.stringify(p.value);
    if (now === last.current) return;
    last.current = now;
    setDraft(createDraft(p.value));
  }, [p.value]);
  const onChange = (d: AnswerRulesDraft) => {
    setDraft(d);
    const set = toCorrectJson({ ...d, autoCheck: true });
    last.current = JSON.stringify(set);
    p.onChange(set);
  };
  return <AnswerRulesBlock draft={draft} onChange={onChange} variant="blank" wording="value" />;
}
