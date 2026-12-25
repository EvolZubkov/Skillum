/**
 * @module features/questions/scenario/scenario-run
 * @description One full-screen run of a «Сценарий в ИС» scenario: the `shared/sim` player mounted
 * on a fixed layer over the page. The same component serves the author's «Сыграть» in the question
 * drawer and the learner's task in a «Сценарий» test, so both see the same player.
 *
 * Fullscreen itself is requested by the caller, synchronously inside the click that starts the run
 * (`requestScenarioFullscreen`): a browser grants it only to a user gesture, and a request made
 * after React has rendered may come too late. A browser that refuses still gets the player over
 * the whole window.
 *
 * The design template's skin. In the SCORM package the player is mounted into the package
 * document, whose head already carries the template stylesheet, so a template restyles the player
 * with `.tbsim …` rules (the «Терминал» template does). On the web the template stylesheet lives
 * only inside the scene's shadow root, and the scene is not even mounted during a run — so the
 * player here gets its OWN shadow root with the same template stylesheet, remapped by the same
 * {@link templateCssForShadow} the scene uses, plus the test's palette on the host. Without a
 * skin the player keeps its built-in look.
 *
 * Steps П2 and П5 (PLAN_sim_trace.md): a participant's run on the web writes the full trace of the
 * participant's actions — the host passes `trace`, and the chunks go to `POST /api/attempts/:id/sim-trace`.
 * The author's checks pass nothing and are not recorded.
 */
import { useEffect, useRef } from "react";
import type { SimResult } from "@shared/sim/contract";
import type { TraceWireChunk } from "@shared/sim/trace-codec";
import type { BakedOptimum, SimScoringInput } from "@shared/sim/grade";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";
import type { ScenarioInput } from "@shared/sim/upgrade";
import { resolveSceneTheme } from "@shared/template/themes";
import { renderScreenInto } from "@shared/template/render-screen";
import type { SimChrome } from "@shared/template/sim-chrome";
import { DS_SHADOW_CSS, hoistFontFaces, templateCssForShadow } from "@/components/template-screen";

/** Ask the browser for fullscreen on the whole document; call it from inside a click. */
export function requestScenarioFullscreen(): void {
  void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

/** A body this small may outlive the page (`keepalive`); browsers cap such bodies at 64 KiB in all. */
const TRACE_KEEPALIVE_MAX_CHARS = 60000;

/** Where a participant's run writes its trace (`ScenarioRunProps.trace`). */
export interface ScenarioTraceTarget {
  /** The attempt the run belongs to. */
  attemptId: string;
  /** The scenario question. */
  questionId: string;
  /** The rules window was shown before this run (it carries the line about recording). */
  rulesShown?: boolean;
}

/**
 * A sender of trace chunks for one run: posts each chunk to the attempt and goes quiet for the rest of the
 * run after the server refuses one (a closed attempt, a run past its cap). Network failures are swallowed —
 * the trace never gets in the way of the run.
 *
 * @param target The attempt and the question.
 * @returns The `send` the player calls with every chunk.
 */
export function webTraceSender(target: ScenarioTraceTarget): (chunk: TraceWireChunk) => Promise<void> {
  let refused = false;
  return async (chunk) => {
    if (refused) return;
    const body = JSON.stringify({ questionId: target.questionId, ...chunk });
    try {
      const res = await fetch(`/api/attempts/${encodeURIComponent(target.attemptId)}/sim-trace`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        credentials: "include",
        keepalive: body.length <= TRACE_KEEPALIVE_MAX_CHARS,
      });
      if (res.status >= 400 && res.status < 500 && res.status !== 429) refused = true;
    } catch {
      // The network is down or the page is going away: the chunk is lost, the run goes on.
    }
  };
}

/** Leave fullscreen if the document is in it. */
export function exitScenarioFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
}

/**
 * The design template's stylesheet and the test's palette, as the screen-template endpoint ships
 * them for the question screen (the player stands in for that screen).
 */
export interface ScenarioSkin {
  /** Template CSS (`base.css` + `theme.css`). */
  css: string;
  /** Design-param overrides as CSS custom properties, set on the host. */
  cssVars?: Record<string, string>;
  /** Design params the template selects on, set as attributes on the host. */
  dataAttrs?: Record<string, string>;
  /** PRD-23: per-theme colour overrides, injected after the template stylesheet. */
  themeCss?: string;
  /** PRD-23: the palette pinned by the author; absent means «Авто». */
  dataTheme?: "light" | "dark";
  /** PRD-23: the template declares a choice of palettes. */
  themed?: boolean;
  /**
   * Step П4в (П4в-9 — П4в-11): the template's layouts of the player's panel and windows and the test's `sim.*`
   * labels, as the question screen route serves them. Absent — the player's built-in chrome.
   */
  sim?: { panel?: string; dialog?: string; labels?: Record<string, string> };
}

/** The player's chrome from a skin: the template's layouts through the shared renderer, the test's labels. */
export function simChromeOf(skin: ScenarioSkin | null | undefined): SimChrome | null {
  const sim = skin?.sim;
  if (!sim) return null;
  return {
    panel: sim.panel ?? null,
    dialog: sim.dialog ?? null,
    labels: sim.labels ?? null,
    render: (root, input) => renderScreenInto(root, input),
  };
}

/**
 * Dress a shadow root as the template's scene: the design system, the template stylesheet, the
 * per-theme colours, and on the host the palette class, the pinned theme and the param overrides —
 * the same pieces, in the same order, as {@link module:client/components/template-screen}.
 *
 * @param host   The shadow host.
 * @param shadow Its (emptied) shadow root.
 * @param skin   What to apply.
 */
export function applySkin(host: HTMLElement, shadow: ShadowRoot, skin: ScenarioSkin): void {
  const ds = document.createElement("style");
  ds.textContent = DS_SHADOW_CSS;
  shadow.appendChild(ds);
  hoistFontFaces(skin.css);
  const style = document.createElement("style");
  style.textContent = templateCssForShadow(skin.css);
  shadow.appendChild(style);
  if (skin.themeCss) {
    const theme = document.createElement("style");
    theme.textContent = skin.themeCss;
    shadow.appendChild(theme);
  }
  if (skin.dataTheme) host.setAttribute("data-theme", skin.dataTheme);
  const prefersDark = !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const resolved = resolveSceneTheme({ pinned: skin.dataTheme, themed: !!skin.themed, systemPrefersDark: prefersDark });
  host.classList.add("ou", resolved === "dark" ? "ou--dark" : "ou--light");
  for (const [name, value] of Object.entries(skin.cssVars ?? {})) host.style.setProperty(name, value);
  for (const [name, value] of Object.entries(skin.dataAttrs ?? {})) host.setAttribute(name, value);
}

export interface ScenarioRunProps {
  scenario: ScenarioInput;
  /**
   * The design template the test is played in. Absent (the author's check in the question
   * drawer, where no test and so no template is chosen) — the player's built-in look.
   */
  skin?: ScenarioSkin | null;
  /** Caption above the task, e.g. «Проверка сценария · результат не сохраняется». */
  caption?: string;
  /**
   * The author's check (the drawers' «Проверка сценария»): the player's result window, closed by «Закрыть»
   * (`PlayerOptions.resultDialog`). A participant's run has none (step П4в, П4в-1): `onClose` follows
   * `onFinish` at once.
   */
  resultDialog?: boolean;
  /**
   * The test's remaining time, seconds: the run then stops at whichever comes first — this or the
   * scenario's own limit. Absent — the scenario's limit alone.
   */
  remainingSeconds?: number | null;
  /** The run ended (before `onClose`). */
  onFinish?: (result: SimResult) => void;
  /** The player is done: right after `onFinish`, or when the author closed the result window of a check. */
  onClose: (result: SimResult | null) => void;
  /**
   * Leaving fullscreen (Esc) ends an author's check. A learner's run must not end on a stray
   * Esc, so the learner host leaves this off.
   */
  closeOnFullscreenExit?: boolean;
  /**
   * A participant's run: the stub of a window too narrow for the scenario (`PlayerOptions.narrowScreen`,
   * PLAN_sim_narrow_screen.md). Which buttons it has is read once, at mount; a fresh callback on a later
   * render is used without remounting. Absent — the author's test run, no check.
   */
  narrowScreen?: { subtitle?: string; onSkip?: () => void; onBack?: () => void };
  /**
   * Step П4: the resolved scoring of the question in the test (`PlayerOptions.scoring`). The player grades
   * the run when it ends — the result handed to `onFinish` carries the route, the optimum and, by axes, the
   * axes. Read once, at mount. Absent — the author's check.
   */
  scoring?: SimScoringInput | null;
  /** Step П4: the optimum the server baked for the question (`simOptimum` of the delivered question). */
  optimum?: BakedOptimum | null;
  /**
   * Steps П2 and П5: a participant's run writes its full trace to this attempt. Read once, at mount. Absent —
   * nothing is recorded (the author's checks).
   */
  trace?: ScenarioTraceTarget | null;
  "data-testid"?: string;
}

/** The run: mounts once per scenario and tears the player down on unmount. */
export function ScenarioRun({
  scenario,
  skin,
  caption,
  resultDialog = false,
  remainingSeconds,
  onFinish,
  onClose,
  closeOnFullscreenExit = false,
  narrowScreen,
  scoring,
  optimum,
  trace,
  "data-testid": testId,
}: ScenarioRunProps) {
  const host = useRef<HTMLDivElement | null>(null);
  // The owner passes fresh callbacks on every render; the player must not remount for that.
  const handlers = useRef({ onFinish, onClose, narrowScreen });
  handlers.current = { onFinish, onClose, narrowScreen };
  // The limit is fixed when the run starts; later ticks of the test timer must not remount it.
  const startRemaining = useRef(remainingSeconds);
  // Read at mount: the skin is fixed for the run, and a refetch must not restart the scenario.
  const startSkin = useRef(skin);
  // Read at mount as well: the grade of a run is fixed when it starts.
  const startGrade = useRef({ scoring, optimum });
  // And the trace target: a run records into the attempt it started in.
  const startTrace = useRef(trace);

  useEffect(() => {
    const hostEl = host.current;
    if (!hostEl) return;
    // With a skin the player lives in a shadow root next to the template stylesheet; a host
    // element takes a shadow root only once, so a remount (a new scenario) reuses it.
    let root: HTMLElement = hostEl;
    const skinNow = startSkin.current;
    if (skinNow?.css) {
      const shadow = hostEl.shadowRoot ?? hostEl.attachShadow({ mode: "open" });
      shadow.replaceChildren();
      applySkin(hostEl, shadow, skinNow);
      root = document.createElement("div");
      root.style.cssText = "position:absolute;inset:0";
      shadow.appendChild(root);
    }
    const limit = startRemaining.current;
    const own = scenario.settings?.limitSeconds ?? null;
    const played: ScenarioInput =
      typeof limit === "number" && limit > 0 && (own === null || limit < own)
        ? ({ ...scenario, settings: { ...scenario.settings, limitSeconds: Math.floor(limit) } } as ScenarioInput)
        : scenario;
    let result: SimResult | null = null;
    const narrow = handlers.current.narrowScreen;
    const player: MountedPlayer = mountPlayer(root, {
      ...(narrow
        ? {
            narrowScreen: {
              subtitle: narrow.subtitle,
              onSkip: narrow.onSkip
                ? () => {
                    exitScenarioFullscreen();
                    handlers.current.narrowScreen?.onSkip?.();
                  }
                : undefined,
              onBack: narrow.onBack
                ? () => {
                    exitScenarioFullscreen();
                    handlers.current.narrowScreen?.onBack?.();
                  }
                : undefined,
            },
          }
        : {}),
      scenario: played,
      // Stored scenarios carry media-library addresses already.
      mediaUrl: (file) => file,
      resultDialog,
      caption,
      chrome: simChromeOf(startSkin.current),
      ...(startGrade.current.scoring !== undefined
        ? { scoring: startGrade.current.scoring, optimum: startGrade.current.optimum ?? null }
        : {}),
      ...(startTrace.current
        ? { trace: { send: webTraceSender(startTrace.current), rulesShown: startTrace.current.rulesShown === true } }
        : {}),
      onFinish: (r) => {
        result = r;
        handlers.current.onFinish?.(r);
      },
      onClose: (r) => {
        exitScenarioFullscreen();
        handlers.current.onClose(r ?? result);
      },
    });
    const onFullscreen = () => {
      if (closeOnFullscreenExit && !document.fullscreenElement) handlers.current.onClose(result);
    };
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      player.destroy();
    };
  }, [scenario, caption, resultDialog, closeOnFullscreenExit]);

  return <div ref={host} className="tb-sim-host" data-testid={testId ?? "scenario-player"} />;
}
