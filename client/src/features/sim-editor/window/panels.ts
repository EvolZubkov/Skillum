/**
 * @module features/sim-editor/window/panels
 * @description What the editor window remembers about its panels between sessions (plan Э2, decision
 * Э2-14; decision 93): the left and right panels shown or hidden, the scenario and images parts of the
 * left panel folded or not, the problems panel open or not. A setting of the author in this browser,
 * not of a scenario: the key has no question id. The two parts of the left panel are never folded
 * together (subsection 5.3).
 */

/** The panels of the window. */
export interface PanelPrefs {
  left: boolean;
  right: boolean;
  /** The scenario part of the left panel is folded to its header. */
  scenarioFolded: boolean;
  /** The images part of the left panel is open. */
  imagesOpen: boolean;
  /** The problems panel above the status bar is open. */
  checks: boolean;
}

/** The storage key. */
export const PANELS_KEY = "tb.simEditor.panels";

/** The panels of a first session. */
export const DEFAULT_PANELS: PanelPrefs = { left: true, right: true, scenarioFolded: false, imagesOpen: false, checks: false };

/**
 * Keeps the rule that both parts of the left panel are never folded at once: folded scenario means
 * open images.
 *
 * @param p - The prefs.
 * @returns The prefs that hold the rule.
 */
export function normalizePanels(p: PanelPrefs): PanelPrefs {
  return p.scenarioFolded && !p.imagesOpen ? { ...p, imagesOpen: true } : p;
}

/**
 * Reads the remembered panels.
 *
 * @param storage - Where they are kept.
 * @returns The prefs, defaults for anything missing or unreadable.
 */
export function readPanels(storage: Pick<Storage, "getItem"> | null = safeStorage()): PanelPrefs {
  try {
    const raw = storage?.getItem(PANELS_KEY);
    if (!raw) return DEFAULT_PANELS;
    const v = JSON.parse(raw) as Partial<Record<keyof PanelPrefs, unknown>>;
    const pick = (k: keyof PanelPrefs) => (typeof v[k] === "boolean" ? (v[k] as boolean) : DEFAULT_PANELS[k]);
    return normalizePanels({
      left: pick("left"), right: pick("right"), scenarioFolded: pick("scenarioFolded"), imagesOpen: pick("imagesOpen"), checks: pick("checks"),
    });
  } catch {
    return DEFAULT_PANELS;
  }
}

/**
 * Remembers the panels.
 *
 * @param p - The prefs.
 * @param storage - Where to keep them.
 */
export function writePanels(p: PanelPrefs, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try {
    storage?.setItem(PANELS_KEY, JSON.stringify(p));
  } catch {
    // A full or closed storage only loses the memory of the panels.
  }
}

/**
 * Folds or unfolds a part of the left panel, keeping the rule of the two parts: folding the scenario
 * opens the images; folding the images while the scenario is folded unfolds the scenario.
 *
 * @param p - The prefs.
 * @param part - The part.
 * @returns The new prefs.
 */
export function togglePart(p: PanelPrefs, part: "scenario" | "images"): PanelPrefs {
  if (part === "scenario") return normalizePanels({ ...p, scenarioFolded: !p.scenarioFolded });
  if (p.imagesOpen && p.scenarioFolded) return { ...p, imagesOpen: false, scenarioFolded: false };
  return { ...p, imagesOpen: !p.imagesOpen };
}

/**
 * The browser storage, if it can be used.
 *
 * @returns `localStorage` or `null`.
 */
function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
