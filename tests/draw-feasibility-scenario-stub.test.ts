/**
 * @module tests/draw-feasibility-scenario-stub
 * @description Publication feasibility of a scenario item reads the SAME pool as the attempt start
 * (`scenarioPool`, PLAN_sim_drawer_editor.md Р-3): a «Новый сценарий» stub without a published
 * scenario is not something a random draw can deliver, so a bank of stubs only is an empty item.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    getTest: vi.fn(),
    getTestSections: vi.fn(),
    getTestScenarios: vi.fn(),
    getQuestionsByTopic: vi.fn(),
    getTopic: vi.fn(),
    getAdaptiveLevels: vi.fn(),
    getTestQuestionScoring: vi.fn(),
    getScales: vi.fn(),
    getResultVariables: vi.fn(),
    getQuestionMeasurements: vi.fn(),
  },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { assessTestPublish } from "../server/services/draw-feasibility";

const TEST = { id: "test1", title: "Работа в СЭД", mode: "scenario", status: "draft", ownerId: "u1" };
const ITEM = { id: "it1", testId: "test1", topicId: "bank", questionId: null, title: null, required: true, sortOrder: 0 };
const PUBLISHED = { scenario: { format: "skillum.sim-scenario", version: 3 } };
const question = (id: string, dataJson: unknown) => ({ id, topicId: "bank", type: "simulation", prompt: id, dataJson, tags: [] });

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.getTest.mockResolvedValue(TEST);
  storageMock.getTestSections.mockResolvedValue([]);
  storageMock.getTestScenarios.mockResolvedValue([ITEM]);
  storageMock.getTopic.mockResolvedValue({ id: "bank", name: "Работа в СЭД" });
  storageMock.getAdaptiveLevels.mockResolvedValue([]);
  storageMock.getTestQuestionScoring.mockResolvedValue([]);
  storageMock.getScales.mockResolvedValue([]);
  storageMock.getResultVariables.mockResolvedValue([]);
  storageMock.getQuestionMeasurements.mockResolvedValue([]);
});

describe("assessTestPublish — заготовки в банке сценариев", () => {
  it("банк только из заготовок — пункту выдать нечего", async () => {
    storageMock.getQuestionsByTopic.mockResolvedValue([question("stub", {})]);
    const findings = await assessTestPublish("test1");
    expect(findings.flatMap((f) => f.issues.map((i) => i.kind))).toContain("scenario_item_empty");
  });

  it("опубликованный сценарий рядом с заготовкой — пункт выполним", async () => {
    storageMock.getQuestionsByTopic.mockResolvedValue([question("stub", {}), question("s1", PUBLISHED)]);
    const findings = await assessTestPublish("test1");
    expect(findings.flatMap((f) => f.issues.map((i) => i.kind))).not.toContain("scenario_item_empty");
  });
});
