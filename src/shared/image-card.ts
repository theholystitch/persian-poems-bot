import * as fs from "fs";
import * as path from "path";
import { Resvg } from "@resvg/resvg-js";
import { escapeHtml } from "./rich-message";

/**
 * کارت تصویری فال حافظ: designed SVG template rendered to PNG
 * (1080×1350, 4:5) with resvg + the Vazirmatn weights
 * (assets/fonts/Vazirmatn-*.ttf, SIL OFL 1.1 — see OFL.txt there).
 * The .ttf files are not committed to git; fetch them once with
 * `npm run fetch-fonts` (Docker does this at image build time).
 * ExtraBold heading, SemiBold verses, Light interpretation, Regular
 * footer; the ghazal number is converted to Persian digits in code.
 * Set FONT_DIR to a directory of .ttf files (and FONT_FAMILY to its
 * family name) to render cards with a custom font instead.
 * Deliberately NOT AI-generated imagery: Persian text in generated
 * images garbles, while a typeset template keeps every letter exact.
 * Scope: فال حافظ only (not بیت تصادفی / poem pages). Theme: paper
 * («کاغذ کهنه») only in the UI; other palettes stay internal/unused.
 */

type CardTheme = "paper" | "teal" | "minimal";

const CARD_THEMES: { id: CardTheme; labelFa: string }[] = [
  { id: "paper", labelFa: "📜 کاغذ کهنه" },
  { id: "teal", labelFa: "🌙 شب فیروزه‌ای" },
  { id: "minimal", labelFa: "🤍 مینیمال" },
];

function isCardTheme(value: string): value is CardTheme {
  return CARD_THEMES.some((t) => t.id === value);
}

type ThemePalette = {
  bgFrom: string;
  bgTo: string;
  ink: string;
  accent: string;
  muted: string;
  frame: string;
};

const PALETTES: Record<CardTheme, ThemePalette> = {
  paper: {
    bgFrom: "#f9efd6",
    bgTo: "#ecd7ab",
    ink: "#33241a",
    accent: "#9a6a2f",
    muted: "#7a5c3d",
    frame: "#9a6a2f",
  },
  teal: {
    bgFrom: "#0a4a45",
    bgTo: "#062a33",
    ink: "#f3e5c3",
    accent: "#e8c877",
    muted: "#b9d3cb",
    frame: "#e8c877",
  },
  minimal: {
    bgFrom: "#ffffff",
    bgTo: "#f4f4f2",
    ink: "#161616",
    accent: "#161616",
    muted: "#6b6b6b",
    frame: "#c9c9c9",
  },
};

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1350;
/** Bump when the layout changes so cached Telegram file_ids are not reused. */
const CARD_LAYOUT_VERSION = 4;

/**
 * Widest a text line (verse or interpretation) may be, in px. The inner
 * frame spans x=58..1022, so 880 (≈81% of the card) keeps ≥42px of
 * clear padding inside the frame on both sides. Testing spotted the
 * ghazal-136 interpretation crossing both frame borders when wrapping
 * used a flat 0.40em/char estimate against a 860px target: the Light
 * weight actually averages ≈0.47em/char shaped, so lines rendered
 * ~14% wider than estimated. Lines are now measured with the real
 * font metrics (see measureTextWidth) against this cap.
 */
const TEXT_MAX_WIDTH = 880;

/**
 * Weight selection: resvg matches numeric font-weight within the family
 * (specific style family names like "Vazirmatn ExtraBold" fall back to
 * Regular). FONT_FAMILY overrides the family for custom FONT_DIR fonts.
 */
const FONT_FAMILY = process.env.FONT_FAMILY?.trim() || "Vazirmatn";
const FONT = {
  extraBold: { family: FONT_FAMILY, weight: 800 },
  semiBold: { family: FONT_FAMILY, weight: 600 },
  regular: { family: FONT_FAMILY, weight: 400 },
  light: { family: FONT_FAMILY, weight: 300 },
} as const;

/** 255 -> «۲۵۵» for the card heading. */
function toFaDigits(value: number): string {
  return String(value).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
}

type FontSpec = (typeof FONT)[keyof typeof FONT];

type CardInput = {
  /** First two بیت of the fal ghazal (4 مصراع lines). */
  lines: string[];
  ghazalNumber: number;
  interpretation: string;
  /** Internal only — kept «کاغذ کهنه» (paper) as the sole theme. */
  theme?: CardTheme;
  botUsername?: string;
};

/** The one fal-card theme: 📜 کاغذ کهنه. */
const DEFAULT_CARD_THEME: CardTheme = "paper";

/* ------------------------------------------------------------------ */
/* Real font metrics: minimal TTF reader (cmap format 4 + hmtx)      */
/* ------------------------------------------------------------------ */

type FontMetrics = {
  unitsPerEm: number;
  /** codepoint -> advance width in font units */
  advances: Map<number, number>;
  defaultAdvance: number;
};

const metricsCache = new Map<string, FontMetrics | null>();

function fontDir(): string {
  // FONT_DIR: directory of custom .ttf files (pair with FONT_FAMILY).
  const override = process.env.FONT_DIR?.trim();
  if (override) return override;
  // dist/shared/image-card.js and src/shared/image-card.ts are both two
  // levels below the repo root, where assets/fonts lives. Walk up a few
  // levels (and try cwd) so unit tests compiled into a temp dir still
  // find the real fonts instead of silently using fallback metrics.
  let dir = __dirname;
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, "assets", "fonts");
    if (fs.existsSync(path.join(candidate, "Vazirmatn-Light.ttf"))) {
      return candidate;
    }
    dir = path.dirname(dir);
  }
  return path.join(process.cwd(), "assets", "fonts");
}

/** First .ttf in fontDir() whose name contains `needle` (e.g. "Light"). */
function fontFileFor(needle: string): string {
  try {
    const hit = fs
      .readdirSync(fontDir())
      .filter((f) => f.toLowerCase().endsWith(".ttf"))
      .sort()
      .find((f) => f.toLowerCase().includes(needle.toLowerCase()));
    if (hit) return hit;
  } catch {
    /* fall through to the default Vazirmatn name */
  }
  return `Vazirmatn-${needle}.ttf`;
}

/**
 * Parse just enough of a TTF to measure text: head.unitsPerEm,
 * hhea.numberOfHMetrics, hmtx advances and the cmap format-4 subtable
 * (the format Vazirmatn ships). Returns null on any surprise so
 * callers can fall back to a conservative per-character estimate.
 */
function loadFontMetrics(fileName: string): FontMetrics | null {
  const cached = metricsCache.get(fileName);
  if (cached !== undefined) return cached;
  let metrics: FontMetrics | null = null;
  try {
    const buf = fs.readFileSync(path.join(fontDir(), fileName));
    const u16 = (o: number) => buf.readUInt16BE(o);
    const i16 = (o: number) => buf.readInt16BE(o);
    const u32 = (o: number) => buf.readUInt32BE(o);
    const tables = new Map<string, number>();
    for (let i = 0, n = u16(4); i < n; i++) {
      const rec = 12 + i * 16;
      tables.set(buf.toString("ascii", rec, rec + 4), u32(rec + 8));
    }
    const head = tables.get("head");
    const hhea = tables.get("hhea");
    const hmtx = tables.get("hmtx");
    const cmap = tables.get("cmap");
    if (head === undefined || hhea === undefined || hmtx === undefined || cmap === undefined) {
      throw new Error("missing tables");
    }
    const unitsPerEm = u16(head + 18);
    const numHMetrics = u16(hhea + 34);
    const glyphAdvance = (gid: number) =>
      u16(hmtx + Math.min(gid, numHMetrics - 1) * 4);

    // Pick a format-4 cmap subtable (platform 3,1 preferred, else 0,*).
    let subtable = -1;
    for (let i = 0, n = u16(cmap + 2); i < n; i++) {
      const rec = cmap + 4 + i * 8;
      const offset = cmap + u32(rec + 4);
      if (u16(offset) === 4 && (subtable < 0 || u16(rec) === 3)) {
        subtable = offset;
      }
    }
    if (subtable < 0) throw new Error("no cmap format 4");
    const segCount = u16(subtable + 6) / 2;
    const endCodes = subtable + 14;
    const startCodes = endCodes + 2 * segCount + 2;
    const idDeltas = startCodes + 2 * segCount;
    const idRangeOffsets = idDeltas + 2 * segCount;
    const advances = new Map<number, number>();
    for (let seg = 0; seg < segCount; seg++) {
      const end = u16(endCodes + seg * 2);
      const start = u16(startCodes + seg * 2);
      const delta = i16(idDeltas + seg * 2);
      const rangeOffset = u16(idRangeOffsets + seg * 2);
      for (let cp = start; cp <= end && cp !== 0xffff; cp++) {
        let gid: number;
        if (rangeOffset === 0) {
          gid = (cp + delta) & 0xffff;
        } else {
          const glyphIndexAt =
            idRangeOffsets + seg * 2 + rangeOffset + (cp - start) * 2;
          gid = u16(glyphIndexAt);
          if (gid !== 0) gid = (gid + delta) & 0xffff;
        }
        if (gid !== 0) advances.set(cp, glyphAdvance(gid));
      }
    }
    metrics = { unitsPerEm, advances, defaultAdvance: glyphAdvance(0) };
  } catch {
    metrics = null;
  }
  metricsCache.set(fileName, metrics);
  return metrics;
}

/**
 * Summing isolated-form advances overestimates shaped Persian: joining
 * forms are narrower. Measured against rendered cards, ink width is
 * 0.79–0.82× the advance sum; 0.86 keeps a safety margin above that
 * (plus side bearings) so predicted width ≥ rendered width.
 */
const SHAPING_FACTOR = 0.86;
/** Fallback when metrics are unavailable: deliberately wide. */
const FALLBACK_EM_PER_CHAR = 0.52;

/** Predicted rendered width (px) of `text` in the given font file/size. */
function measureTextWidth(text: string, fontFile: string, fontSize: number): number {
  const metrics = loadFontMetrics(fontFile);
  if (!metrics) {
    return Array.from(text).length * fontSize * FALLBACK_EM_PER_CHAR;
  }
  let units = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp === 0x200c || cp === 0x200d || cp === 0x200f) continue; // ZWNJ/ZWJ/RLM
    units += metrics.advances.get(cp) ?? metrics.defaultAdvance;
  }
  return (units / metrics.unitsPerEm) * fontSize * SHAPING_FACTOR;
}

const VERSE_FONT_FILE = fontFileFor("SemiBold");
const INTERPRETATION_FONT_FILE = fontFileFor("Light");

/**
 * Auto-fit verse font size: largest size whose widest مصراع, measured
 * with real SemiBold metrics, stays within TEXT_MAX_WIDTH.
 */
function fitVerseFontSize(lines: string[]): number {
  for (let size = 52; size >= 36; size -= 2) {
    if (lines.every((l) => measureTextWidth(l, VERSE_FONT_FILE, size) <= TEXT_MAX_WIDTH)) {
      return size;
    }
  }
  return 34;
}

/** Word-wrap Persian text to at most `maxChars` characters per line. */
function wrapFaText(text: string, maxChars: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (Array.from(candidate).length <= maxChars || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Word-wrap Persian text so every line measures ≤ `maxWidth` px. */
function wrapFaTextToWidth(
  text: string,
  fontFile: string,
  fontSize: number,
  maxWidth: number
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (
      measureTextWidth(candidate, fontFile, fontSize) <= maxWidth ||
      !current
    ) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

const INTERPRETATION_MAX_LINES = 6;

/**
 * Fit the interpretation into the card: shrink the font until it wraps
 * (by measured Light width, ≤ TEXT_MAX_WIDTH) into
 * INTERPRETATION_MAX_LINES; if still too long, truncate the last line
 * gracefully with «…», again by measured width.
 */
function fitInterpretation(text: string): { lines: string[]; fontSize: number } {
  const clean = text.replace(/\s+/g, " ").trim();
  for (let fontSize = 34; fontSize >= 26; fontSize -= 2) {
    const lines = wrapFaTextToWidth(
      clean,
      INTERPRETATION_FONT_FILE,
      fontSize,
      TEXT_MAX_WIDTH
    );
    if (lines.length <= INTERPRETATION_MAX_LINES) {
      return { lines, fontSize };
    }
    if (fontSize === 26) {
      const kept = lines.slice(0, INTERPRETATION_MAX_LINES);
      let last = kept[kept.length - 1] ?? "";
      while (
        last &&
        measureTextWidth(`${last}…`, INTERPRETATION_FONT_FILE, fontSize) >
          TEXT_MAX_WIDTH
      ) {
        last = Array.from(last).slice(0, -1).join("").trimEnd();
      }
      kept[kept.length - 1] = `${last}…`;
      return { lines: kept, fontSize };
    }
  }
  return { lines: [], fontSize: 26 };
}

function ornament(cx: number, cy: number, color: string): string {
  return (
    `<g stroke="${color}" fill="none" stroke-width="2.5">` +
    `<line x1="${cx - 190}" y1="${cy}" x2="${cx - 46}" y2="${cy}"/>` +
    `<line x1="${cx + 46}" y1="${cy}" x2="${cx + 190}" y2="${cy}"/>` +
    `</g>` +
    `<rect x="${cx - 13}" y="${cy - 13}" width="26" height="26" ` +
    `transform="rotate(45 ${cx} ${cy})" fill="${color}"/>` +
    `<circle cx="${cx - 210}" cy="${cy}" r="5" fill="${color}"/>` +
    `<circle cx="${cx + 210}" cy="${cy}" r="5" fill="${color}"/>`
  );
}

function cornerOrnaments(color: string): string {
  const corners: [number, number, number, number][] = [
    [70, 70, 1, 1],
    [CARD_WIDTH - 70, 70, -1, 1],
    [70, CARD_HEIGHT - 70, 1, -1],
    [CARD_WIDTH - 70, CARD_HEIGHT - 70, -1, -1],
  ];
  return corners
    .map(
      ([x, y, sx, sy]) =>
        `<path d="M ${x + 64 * sx} ${y} L ${x} ${y} L ${x} ${y + 64 * sy}" ` +
        `fill="none" stroke="${color}" stroke-width="3"/>` +
        `<rect x="${x + 22 * sx - 7}" y="${y + 22 * sy - 7}" width="14" height="14" ` +
        `transform="rotate(45 ${x + 22 * sx} ${y + 22 * sy})" fill="${color}"/>`
    )
    .join("");
}

function faText(
  x: number,
  y: number,
  font: FontSpec,
  fontSize: number,
  fill: string,
  text: string
): string {
  // RLM marks keep trailing punctuation («…» / final period) on the
  // correct side in resvg's bidi handling.
  return (
    `<text x="${x}" y="${y}" text-anchor="middle" direction="rtl" unicode-bidi="embed" ` +
    `font-family="${font.family}" font-weight="${font.weight}" ` +
    `font-size="${fontSize}" fill="${fill}">` +
    `\u200F${escapeHtml(text)}\u200F</text>`
  );
}

/** Pure SVG builder (unit-tested: escaping, themes, layout, wrapping). */
function buildCardSvg(input: CardInput): string {
  const palette = PALETTES[input.theme ?? DEFAULT_CARD_THEME];
  const lines = input.lines.map((l) => l.trim()).filter(Boolean).slice(0, 4);
  const verseSize = fitVerseFontSize(lines);
  const verseLineHeight = Math.round(verseSize * 1.72);
  const versesTop = 330;
  const verseTexts = lines
    .map((line, i) =>
      faText(
        540,
        versesTop + verseLineHeight * i,
        FONT.semiBold,
        verseSize,
        palette.ink,
        line
      )
    )
    .join("");

  const interpretation = fitInterpretation(input.interpretation);
  const interpLineHeight = Math.round(interpretation.fontSize * 1.68);
  const interpTop = 792;
  const interpTexts = interpretation.lines
    .map((line, i) =>
      faText(
        540,
        interpTop + interpLineHeight * i,
        FONT.light,
        interpretation.fontSize,
        palette.ink,
        line
      )
    )
    .join("");

  const botUsername = input.botUsername ?? process.env.BOT_USERNAME ?? "YourBotUsername";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" ` +
    `viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">` +
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${palette.bgFrom}"/>` +
    `<stop offset="1" stop-color="${palette.bgTo}"/>` +
    `</linearGradient></defs>` +
    `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="url(#bg)"/>` +
    `<rect x="44" y="44" width="${CARD_WIDTH - 88}" height="${CARD_HEIGHT - 88}" ` +
    `fill="none" stroke="${palette.frame}" stroke-width="2.5"/>` +
    `<rect x="58" y="58" width="${CARD_WIDTH - 116}" height="${CARD_HEIGHT - 116}" ` +
    `fill="none" stroke="${palette.frame}" stroke-width="1" opacity="0.65"/>` +
    cornerOrnaments(palette.accent) +
    faText(540, 158, FONT.extraBold, 68, palette.accent, "فال حافظ") +
    faText(
      540,
      222,
      FONT.extraBold,
      38,
      palette.muted,
      `غزل شمارهٔ ${toFaDigits(input.ghazalNumber)}`
    ) +
    ornament(540, 262, palette.accent) +
    verseTexts +
    ornament(540, 672, palette.accent) +
    faText(540, 738, FONT.extraBold, 42, palette.accent, "تفسیر فال") +
    interpTexts +
    faText(540, 1128, FONT.semiBold, 40, palette.ink, "شاعر: «حافظ شیرازی»") +
    faText(540, 1196, FONT.regular, 30, palette.muted, "از ربات شعر فارسی") +
    `<text x="540" y="1242" text-anchor="middle" direction="ltr" ` +
    `font-family="${FONT.regular.family}" font-weight="${FONT.regular.weight}" font-size="30" fill="${palette.muted}">` +
    `@${escapeHtml(botUsername)}</text>` +
    `</svg>`
  );
}

function fontFiles(): string[] {
  const dir = fontDir();
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith(".ttf"))
      .sort()
      .map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

/** True when at least one card font (.ttf) is present in fontDir(). */
function cardFontsAvailable(): boolean {
  return fontFiles().length > 0;
}

let warnedMissingFonts = false;

/**
 * Log a clear hint (once) when the card fonts have not been fetched.
 * The bot keeps running; only the 🖼 fal card is unavailable.
 */
function warnIfCardFontsMissing(): boolean {
  if (cardFontsAvailable()) return true;
  if (!warnedMissingFonts) {
    warnedMissingFonts = true;
    console.warn(
      "⚠️ فونت کارت فال پیدا نشد؛ کارت تصویری غیرفعال است. " +
        "برای فعال‌کردنش اجرا کنید: npm run fetch-fonts\n" +
        "⚠️ Fal-card fonts not found; the image card is disabled. " +
        "Run `npm run fetch-fonts` to download Vazirmatn into assets/fonts/."
    );
  }
  return false;
}

/** Render one fal card to a PNG buffer (1080×1350). Throws on failure. */
function renderCardPng(input: CardInput): Buffer {
  if (!warnIfCardFontsMissing()) {
    throw new Error(
      "fal-card fonts missing — run `npm run fetch-fonts` " +
        "(فونت کارت فال نیست؛ npm run fetch-fonts را اجرا کنید)"
    );
  }
  const svg = buildCardSvg(input);
  const resvg = new Resvg(svg, {
    font: {
      fontFiles: fontFiles(),
      loadSystemFonts: false,
      defaultFontFamily: FONT_FAMILY,
    },
    fitTo: { mode: "width", value: CARD_WIDTH },
  });
  return Buffer.from(resvg.render().asPng());
}

export {
  CARD_HEIGHT,
  CARD_LAYOUT_VERSION,
  CARD_THEMES,
  CARD_WIDTH,
  DEFAULT_CARD_THEME,
  INTERPRETATION_FONT_FILE,
  TEXT_MAX_WIDTH,
  VERSE_FONT_FILE,
  buildCardSvg,
  cardFontsAvailable,
  fitInterpretation,
  fitVerseFontSize,
  isCardTheme,
  measureTextWidth,
  renderCardPng,
  warnIfCardFontsMissing,
  wrapFaText,
  wrapFaTextToWidth,
  type CardInput,
  type CardTheme,
};
