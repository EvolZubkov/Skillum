// @vitest-environment jsdom
/**
 * @module features/sim-editor/__tests__/rule-set-wording.test
 * @description Task 13.1 of the console plan (owner, 2026-12-23): the rule block of a condition — a reaction of a
 * scene, a command of a console — speaks of a value, not of an answer; the question keeps its own labels.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AnswerRuleSet } from "@shared/answer-check";
import { RuleSetEditor } from "../reactions/rule-set-editor";
import { AnswerRulesBlock } from "@/features/questions/answer-rules/answer-rules-block";
import { createDraft } from "@/features/questions/answer-rules/answer-rules-model";

const SET: AnswerRuleSet = { answerKind: "text", join: "any", rules: [{ kind: "text", match: "regex", value: "^eth0$" }] };

afterEach(cleanup);

describe("подписи правила значения", () => {
  it("условие говорит о значении: «Значение — это», «Условие выполнено, если подходит», «Проверить значение»", () => {
    render(<RuleSetEditor value={SET} onChange={() => {}} />);
    expect(screen.getByText("Значение — это")).toBeTruthy();
    expect(screen.getByText("Условие выполнено, если подходит")).toBeTruthy();
    expect(screen.getByText("Проверить значение")).toBeTruthy();
    expect(screen.queryByText("Ответ участника — это")).toBeNull();
    expect(screen.queryByText("Проверить ответ")).toBeNull();
  });

  it("пустое условие и вид значения говорят о значении, а не об участнике", () => {
    render(<RuleSetEditor value={{ answerKind: "text", join: "any", rules: [] }} onChange={() => {}} />);
    expect(screen.getByText("Правил пока нет. Пока их нет, условие не выполняется.")).toBeTruthy();
    expect(screen.getByText("Значение — текст, поэтому правила сравнивают слова.")).toBeTruthy();
    expect(screen.queryByText(/приносит баллов/)).toBeNull();
  });

  it("проба условия называет вердикт «Подходит» и «Не подходит»", () => {
    render(<RuleSetEditor value={SET} onChange={() => {}} />);
    const probe = screen.getByLabelText("Проверить значение");
    fireEvent.change(probe, { target: { value: "eth0" } });
    expect(screen.getByTestId("answer-rules-verdict").textContent).toBe("Подходит");
    fireEvent.change(probe, { target: { value: "eth1" } });
    expect(screen.getByTestId("answer-rules-verdict").textContent).toBe("Не подходит");
  });

  it("вопрос и верное значение поля сохраняют язык ответа", () => {
    render(<AnswerRulesBlock draft={createDraft(SET)} onChange={() => {}} variant="blank" />);
    expect(screen.getByText("Ответ участника — это")).toBeTruthy();
    expect(screen.getByText("Ответ засчитывается, если выполнено")).toBeTruthy();
    expect(screen.getByText("Проверить ответ")).toBeTruthy();
  });
});
