/**
 * @module client/pages/learner/use-toast-clearance
 * @description Keeps the toast stack of the attempt screen clear of the scene footer.
 *
 * Toasts of the design system stack in the bottom-right corner (`.ou-toast-stack`), and the
 * question screen of every design template puts its primary action — «Принять», «Далее»,
 * «Завершить тест» — in the same corner, in the footer row `.tb-scene__foot`. A toast shown
 * while a question is on screen therefore covered the action for its whole life: on the test
 * stand (2026-12-26) the resume toast «Тест восстановлен» sat on «Принять» of a scenario for
 * five seconds.
 *
 * The hook measures how far the footer reaches up from the bottom of the viewport and
 * publishes it as {@link TOAST_CLEARANCE_VAR} on the document root; `tb-components.css` adds
 * it to the bottom offset of the stack, so a toast appears right above the footer, in the
 * same corner. The footer lives in the shadow root of the template host
 * (`[data-template-screen]`), so the hook watches those roots for re-renders and the window
 * for resizes. A screen without such a footer leaves the variable unset — the stack keeps
 * its usual place.
 */
import { useEffect } from "react";

/** CSS custom property, on `document.documentElement`, read by `.ou-toast-stack`. */
export const TOAST_CLEARANCE_VAR = "--tb-toast-clearance";

/** Host element of a template screen (see `components/template-screen`). */
const HOST_SELECTOR = "[data-template-screen]";

/** How many frames the hook waits for a freshly inserted host to attach its shadow root. */
const MAX_SHADOW_RETRIES = 30;

/** The footer row of a template scene that carries the navigation buttons. */
const FOOT_SELECTOR = ".tb-scene__foot";

/**
 * How many pixels, from the bottom of the viewport, the toast stack has to leave free so it
 * does not cover a visible scene footer.
 *
 * @param doc document to search for template hosts
 * @param viewportHeight height of the viewport, px
 * @returns the distance from the footer top to the viewport bottom; `0` without a visible footer
 */
export function measureToastClearance(doc: Document, viewportHeight: number): number {
  let clearance = 0;
  doc.querySelectorAll(HOST_SELECTOR).forEach((host) => {
    const foot = host.shadowRoot?.querySelector(FOOT_SELECTOR);
    if (!foot) return;
    const rect = foot.getBoundingClientRect();
    // Hidden, below the fold or scrolled away: nothing on screen for a toast to cover.
    if (rect.height <= 0 || rect.top >= viewportHeight || rect.bottom <= 0) return;
    clearance = Math.max(clearance, Math.ceil(viewportHeight - Math.max(rect.top, 0)));
  });
  return clearance;
}

/**
 * Publish {@link TOAST_CLEARANCE_VAR} while the calling screen is mounted, and remove it on
 * unmount so other screens keep the default toast position.
 */
export function useToastClearance(): void {
  useEffect(() => {
    const root = document.documentElement;
    const nextFrame: (cb: () => void) => number =
      typeof window.requestAnimationFrame === "function"
        ? (cb) => window.requestAnimationFrame(cb)
        : (cb) => window.setTimeout(cb, 16);
    const cancelFrame: (id: number) => void =
      typeof window.cancelAnimationFrame === "function"
        ? (id) => window.cancelAnimationFrame(id)
        : (id) => window.clearTimeout(id);

    let frame = 0;
    let applied = "";
    // A new template host is inserted BEFORE its shadow root is attached (the host does it in
    // an effect), and nothing inside a shadow tree reaches the body observer — so a host seen
    // without a shadow root is looked at again on the next frames, a bounded number of times.
    let waitingForShadow = 0;
    const observedRoots = new WeakSet<ShadowRoot>();

    // Re-measurement is coalesced into one frame: the timer of the scene alone mutates the
    // shadow tree every second.
    const schedule = () => {
      if (!frame) frame = nextFrame(apply);
    };
    const shadowObserver = new MutationObserver(schedule);
    // A screen switch mounts a NEW template host; the body observer notices it.
    const bodyObserver = new MutationObserver(schedule);

    /** @returns whether every template host already has its shadow root */
    function observeHosts(): boolean {
      let ready = true;
      document.querySelectorAll(HOST_SELECTOR).forEach((host) => {
        const shadow = host.shadowRoot;
        if (!shadow) { ready = false; return; }
        if (observedRoots.has(shadow)) return;
        observedRoots.add(shadow);
        shadowObserver.observe(shadow, { childList: true, subtree: true });
      });
      return ready;
    }

    function apply(): void {
      frame = 0;
      if (!observeHosts() && waitingForShadow < MAX_SHADOW_RETRIES) {
        waitingForShadow += 1;
        schedule();
      } else {
        waitingForShadow = 0;
      }
      const px = measureToastClearance(document, window.innerHeight);
      const value = px > 0 ? `${px}px` : "";
      if (value === applied) return;
      applied = value;
      if (value) root.style.setProperty(TOAST_CLEARANCE_VAR, value);
      else root.style.removeProperty(TOAST_CLEARANCE_VAR);
    }

    bodyObserver.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    schedule();

    return () => {
      if (frame) cancelFrame(frame);
      bodyObserver.disconnect();
      shadowObserver.disconnect();
      window.removeEventListener("resize", schedule);
      root.style.removeProperty(TOAST_CLEARANCE_VAR);
    };
  }, []);
}
