/**
 * @module shared/sim/mask
 * @description Input mask of a text field (`fields[].mask`; v2-design section 1, «Поля: маска и
 * вид текста»). `0` is a digit, `А` (Cyrillic) or `A` (Latin) a letter of any alphabet, `*` a letter
 * or a digit, `\` makes the next character a constant, and any other character is a constant that
 * the mask puts in by itself («ВХ-0000», «00.00.0000», «+7 (000) 000-00-00»).
 *
 * The value is stored WITH its constants («ВХ-1183») and the checks judge it in that form. A
 * character that fits no slot is dropped silently — it is not an error; an unfinished value is kept
 * as it is, without the constants that would follow the last typed character. Pasted text goes
 * through the same mask. The engine applies the mask on commit (so every host stores the same
 * value) and the player applies it while the participant types; `applyMask` is stable on its own
 * output, so applying it twice changes nothing.
 */

/** One position of a mask: a slot the participant fills, or a constant character. */
type MaskSlot =
  | { kind: "digit" | "letter" | "alnum" }
  | { kind: "constant"; char: string };

const DIGIT = /^\p{Nd}$/u;
const LETTER = /^\p{L}$/u;

/** Split a mask into its positions; a trailing lone `\` is kept as a constant backslash. */
function parse(mask: string): MaskSlot[] {
  const slots: MaskSlot[] = [];
  const chars = Array.from(mask);
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    if (c === "\\") {
      slots.push({ kind: "constant", char: chars[i + 1] ?? "\\" });
      i += 1;
    } else if (c === "0") slots.push({ kind: "digit" });
    else if (c === "A" || c === "А") slots.push({ kind: "letter" });
    else if (c === "*") slots.push({ kind: "alnum" });
    else slots.push({ kind: "constant", char: c });
  }
  return slots;
}

/** Whether a character fits a slot the participant fills. */
function fits(kind: "digit" | "letter" | "alnum", c: string): boolean {
  if (kind === "digit") return DIGIT.test(c);
  if (kind === "letter") return LETTER.test(c);
  return DIGIT.test(c) || LETTER.test(c);
}

/**
 * Pass text through a mask.
 *
 * Each character of `raw` goes to the next slot: a constant the participant typed is taken as the
 * constant, a constant they skipped is put in by itself, a character that does not fit is dropped.
 * Constants after the last placed character are not added; what does not fit the mask is cut.
 *
 * @param mask The field's mask.
 * @param raw  Typed or pasted text, possibly already masked.
 * @returns The value with its constants.
 */
export function applyMask(mask: string, raw: string): string {
  const slots = parse(mask);
  let out = "";
  let pending = "";
  let at = 0;
  for (const c of Array.from(raw)) {
    if (at >= slots.length) break;
    let placed = false;
    while (at < slots.length) {
      const slot = slots[at];
      if (slot.kind === "constant") {
        if (c === slot.char) {
          out += pending + c;
          pending = "";
          at += 1;
          placed = true;
          break;
        }
        pending += slot.char;
        at += 1;
        continue;
      }
      if (fits(slot.kind, c)) {
        out += pending + c;
        pending = "";
        at += 1;
        placed = true;
      }
      break;
    }
    if (!placed) {
      // The character fits nowhere here: forget the constants walked past for it.
      at -= Array.from(pending).length;
      pending = "";
    }
  }
  return out;
}

/**
 * The template an empty field shows: slots as underscores, constants as they are.
 *
 * @param mask The field's mask.
 * @returns For example «ВХ-____».
 */
export function maskTemplate(mask: string): string {
  return parse(mask).map((s) => (s.kind === "constant" ? s.char : "_")).join("");
}
