/**
 * @module shared/sim/scene-graph
 * @description The graph of the scenes of a device by the reactions «Перейти на сцену», and what the checks of
 * subsection 2.6 read from it (decisions 86, 97): the scenes reached from the start, the scenes that finish or fail the
 * run, the dead ends — reached scenes from which neither a finale nor a failure can be reached.
 *
 * The validator and the «Переходы» view of the map (card 10.37) read one graph, so the map marks exactly the scenes the
 * checks name: a loop of two scenes without a way out is a dead end with non-zero counters, and a scene only an
 * unreachable one leads to is unreachable itself.
 *
 * Pure and framework-free.
 */
import type { Scene } from "./contract";

/** A move of the graph: the target and whether a condition, «Иначе» or a delay stands before it. */
interface Edge {
  to: string;
  conditional: boolean;
}

/** The scene graph of one device. */
export class SceneGraph {
  private readonly edges = new Map<string, Edge[]>();
  /** Scenes with a reaction «Завершить прогон». */
  readonly finishScenes = new Set<string>();
  /** Scenes with a reaction «Провал». */
  readonly failScenes = new Set<string>();
  /** How many reactions «Завершить прогон» the device has. */
  finishCount = 0;

  /**
   * Adds a move.
   *
   * @param from - The scene of the reaction.
   * @param to - The scene it goes to.
   * @param conditional - The reaction stands in a branch with a condition or in «Иначе».
   */
  edge(from: string, to: string, conditional: boolean): void {
    this.edges.set(from, [...(this.edges.get(from) ?? []), { to, conditional }]);
  }

  /**
   * Marks a reaction «Завершить прогон».
   *
   * @param scene - Its scene.
   */
  finish(scene: string): void {
    this.finishScenes.add(scene);
    this.finishCount += 1;
  }

  /**
   * Marks a reaction «Провал».
   *
   * @param scene - Its scene.
   */
  fail(scene: string): void {
    this.failScenes.add(scene);
  }

  /**
   * Does the scene finish the run in its `onEnter`?
   *
   * @param scene - The scene.
   * @returns Whether a branch or «Иначе» of entering it holds «Завершить прогон».
   */
  finishOnEnter(scene: Scene): boolean {
    const r = scene.onEnter;
    if (!r) return false;
    return [...(r.branches ?? []).map((b) => b.effects), r.otherwise ?? []].some((l) => l.some((e) => "finish" in e));
  }

  /**
   * The scenes reached from a scene, itself included.
   *
   * @param start - The scene.
   * @returns The scene ids.
   */
  reach(start: string): Set<string> {
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length) {
      for (const { to } of this.edges.get(queue.shift()!) ?? []) {
        if (!seen.has(to)) { seen.add(to); queue.push(to); }
      }
    }
    return seen;
  }

  /**
   * Scenes from which some scene of `targets` is reachable, the targets included.
   *
   * @param targets - The scenes to reach.
   * @returns The scene ids.
   */
  canReach(targets: Set<string>): Set<string> {
    const live = new Set(targets);
    let grew = true;
    while (grew) {
      grew = false;
      for (const [from, list] of this.edges) {
        if (!live.has(from) && list.some((e) => live.has(e.to))) { live.add(from); grew = true; }
      }
    }
    return live;
  }

  /**
   * Does some transition of the scene stand under a condition (and there is at least one)? A dead end of such a scene
   * is a warning, not an error: the author may count on the condition.
   *
   * @param scene - The scene.
   * @returns Whether it does.
   */
  onlyConditional(scene: string): boolean {
    const list = this.edges.get(scene) ?? [];
    return list.length > 0 && list.some((e) => e.conditional);
  }
}

/** What the checks of subsection 2.6 read from the graph of a device. */
export interface SceneFlow {
  /** Scenes reached from the start, the start included. */
  reached: Set<string>;
  /** Scenes of the device that are not reached. */
  unreachable: string[];
  /**
   * Reached scenes from which no finale and no failure can be reached. Empty while the device has no «Завершить
   * прогон» at all: that is an error of its own.
   */
  deadEnds: string[];
}

/**
 * The reach of a device: unreachable scenes and dead ends (decisions 86, 97; card 10.37).
 *
 * @param graph - The graph of the device.
 * @param scenes - The scenes of the device in their order.
 * @param start - The start scene.
 * @returns The flow; no start scene — nothing is reached and nothing is reported.
 */
export function sceneFlow(graph: SceneGraph, scenes: string[], start: string): SceneFlow {
  if (!scenes.includes(start)) return { reached: new Set(), unreachable: [], deadEnds: [] };
  const reached = graph.reach(start);
  const unreachable = scenes.filter((id) => !reached.has(id));
  if (!graph.finishScenes.size) return { reached, unreachable, deadEnds: [] };
  const live = graph.canReach(new Set([...graph.finishScenes, ...graph.failScenes]));
  const deadEnds = [...reached].filter((id) => !live.has(id));
  return { reached, unreachable, deadEnds };
}
