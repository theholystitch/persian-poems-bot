import { HAFEZ_FAL_INTERPRETATIONS } from "./hafez-fal-data";

/**
 * Hafez fal interpretation lookup. Data vendored from
 * github.com/mahmoud-eskandari/HafezFaalDatabase (GPL-3.0), re-keyed to
 * Ganjoor ghazal numbers by first-مصراع matching (see hafez-fal-data.ts).
 * Stateless callback `fal_tafsir:<ghazalNumber>` appends the interpretation
 * into the same fal message, so it works from daily broadcasts too.
 */

const FAL_TAFSIR_CALLBACK_PREFIX = "fal_tafsir:";

function ghazalNumberFromLink(link: string): number | null {
  const m = link.match(/\/hafez\/ghazal\/sh(\d+)\/?$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 1 && n <= 495 ? n : null;
}

function falInterpretationForNumber(n: number | null | undefined): string | null {
  if (n == null || !Number.isInteger(n)) return null;
  return HAFEZ_FAL_INTERPRETATIONS[n] ?? null;
}

function falInterpretationForLink(link: string): string | null {
  return falInterpretationForNumber(ghazalNumberFromLink(link));
}

function falTafsirCallback(ghazalNumber: number): string {
  return `${FAL_TAFSIR_CALLBACK_PREFIX}${ghazalNumber}`;
}

/** Parse `fal_tafsir:<n>`; null for anything else / out of range. */
function parseFalTafsirCallback(data: string): number | null {
  const m = data.match(/^fal_tafsir:(\d{1,3})$/);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 495 ? n : null;
}

export {
  FAL_TAFSIR_CALLBACK_PREFIX,
  falInterpretationForLink,
  falInterpretationForNumber,
  falTafsirCallback,
  ghazalNumberFromLink,
  parseFalTafsirCallback,
};
