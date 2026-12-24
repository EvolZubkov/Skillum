/**
 * @module demo/lib/find
 * @description Finding things on the page the way a person sees them: by the words on them, their accessible name,
 * their role, a CSS selector as the last resort. Runs inside the page through `Page.eval`.
 */

/**
 * The page function that finds one visible element and returns its frame, scrolled into view.
 * `spec` fields: `sel` — CSS; `text` — the visible text (exact, trimmed) or `/regex/`; `label` — aria-label or title,
 * exact or `/regex/`; `role` — the role or tag group (button, menuitem, option, tab, treeitem, textbox); `within` —
 * CSS of the container, the last visible one wins (the newest popover); `nth` — which match, from 0; `last` — the
 * last match.
 *
 * @param {object} spec - What to find.
 * @returns {{x:number,y:number,w:number,h:number,cx:number,cy:number,text:string}|null}
 */
export function FIND(spec) {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const st = getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none" && Number(st.opacity) > 0.05;
  };
  const match = (value, want) => {
    if (want == null) return true;
    const v = (value ?? "").replace(/\s+/g, " ").trim();
    if (want.startsWith("/") && want.lastIndexOf("/") > 0) {
      const i = want.lastIndexOf("/");
      return new RegExp(want.slice(1, i), want.slice(i + 1)).test(v);
    }
    return v === want;
  };
  const ROLE = {
    button: "button,[role=button]",
    menuitem: "[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]",
    option: "[role=option]",
    tab: "[role=tab]",
    treeitem: "[role=treeitem]",
    textbox: "input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea,[contenteditable=true],[role=textbox]",
    combobox: "[role=combobox],select",
    dialog: "[role=dialog]",
  };
  let roots = [document];
  if (spec.within) {
    const all = [...document.querySelectorAll(spec.within)].filter(visible);
    if (!all.length) return null;
    roots = [all[all.length - 1]];
  }
  const css = spec.sel ?? (spec.role ? ROLE[spec.role] ?? `[role=${spec.role}]` : "*");
  const found = [];
  for (const root of roots) {
    for (const el of root.querySelectorAll(css)) {
      if (!visible(el)) continue;
      if (spec.label != null && !match(el.getAttribute("aria-label") ?? el.getAttribute("title"), spec.label)) continue;
      if (spec.text != null) {
        if (!match(el.innerText ?? el.textContent, spec.text)) continue;
        // The innermost element with this text, not every ancestor of it.
        if (!spec.sel && !spec.role && [...el.children].some((c) => visible(c) && match(c.innerText, spec.text))) continue;
      }
      if (spec.disabled === false && (el.disabled || el.getAttribute("aria-disabled") === "true")) continue;
      found.push(el);
    }
  }
  const el = spec.last ? found[found.length - 1] : found[spec.nth ?? 0];
  if (!el) return null;
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2, text: (el.innerText ?? "").slice(0, 60) };
}
