import type { Bot, Context, InlineKeyboard } from "grammy";
import { canEditRichText } from "./menu-delivery";
import { fullPoetName } from "./poet-pool";

/**
 * Rich messages (Bot API 10.1+ `sendRichMessage` / `editMessageText` with a
 * `rich_message` parameter, `InputRichMessage { html, is_rtl }`).
 *
 * grammY 1.42 / @grammyjs/types has no typing for these methods yet, so they
 * are called through `bot.api.raw` / `ctx.api.raw` with a local cast. The raw
 * proxy forwards any method name to the same Bot API endpoint (and token)
 * grammY itself uses — no separate fetch, no token handling here.
 *
 * Every send helper throws on failure; callers MUST fall back to the plain
 * `sendMessage` path (see shared/send-poem-message) so content always arrives
 * even if rich messages are rejected for any reason.
 *
 * Limits (Bot API): 32768 chars and 500 blocks per rich message. Poems are
 * deliberately NOT tables (feedback, 2026-12-29): each بیت is an
 * elegant centered paragraph. Long poems paginate at ~10 بیت per page with
 * an «ادامهٔ شعر» button (2026-12-30 feedback: a whole long poem in one
 * blockquote gets shrunk/collapsed by Telegram), so no blockquote wrapper
 * around verses either. Tables are reserved for lists and statistics.
 */

const RICH_MAX_CHARS = 32_768;
/** Stay safely under RICH_MAX_CHARS including heading/footer markup. */
const RICH_SAFE_CHARS = 30_000;
/** بیت paragraphs are blocks; stay safely under the 500-block cap. */
const RICH_MAX_COUPLETS_PER_PART = 250;
/** بیت per poem page when paginating (ادامه button). */
const POEM_PAGE_COUPLETS = 10;
/** Poems up to this many بیت (most غزل‌ها) render whole on one page. */
const POEM_SINGLE_PAGE_MAX = 12;
/** Back-compat alias (older tests/imports). */
const RICH_MAX_ROWS_PER_PART = RICH_MAX_COUPLETS_PER_PART;

type InputRichMessage = {
  html: string;
  is_rtl?: boolean;
  skip_entity_detection?: boolean;
};

type RichRawApi = {
  sendRichMessage(payload: {
    chat_id: number | string;
    rich_message: InputRichMessage;
    reply_markup?: { inline_keyboard: unknown[][] };
  }): Promise<unknown>;
  editMessageText(payload: {
    chat_id?: number | string;
    message_id?: number;
    inline_message_id?: string;
    rich_message: InputRichMessage;
    reply_markup?: { inline_keyboard: unknown[][] };
  }): Promise<unknown>;
};

function richRaw(api: Bot["api"] | Context["api"]): RichRawApi {
  return api.raw as unknown as RichRawApi;
}

function richInput(html: string): InputRichMessage {
  return { html, is_rtl: true, skip_entity_detection: true };
}

function markupOf(keyboard?: InlineKeyboard) {
  return keyboard ? { inline_keyboard: keyboard.inline_keyboard } : undefined;
}

/** Send rich HTML parts as new messages; keyboard rides on the last part. Throws on failure. */
async function sendRichPartsToChat(
  bot: Bot,
  chatId: number | string,
  parts: string[],
  keyboard?: InlineKeyboard
): Promise<void> {
  const raw = richRaw(bot.api);
  for (let i = 0; i < parts.length; i++) {
    await raw.sendRichMessage({
      chat_id: chatId,
      rich_message: richInput(parts[i]),
      ...(i === parts.length - 1 ? { reply_markup: markupOf(keyboard) } : {}),
    });
  }
}

/**
 * Deliver rich HTML parts in a conversation: when triggered from an inline
 * button, the first part edits that message in place (same UX as the plain
 * path) and any remaining parts are new messages. Throws on failure so the
 * caller can fall back to plain text.
 */
async function editOrSendRichParts(
  ctx: Context,
  parts: string[],
  keyboard?: InlineKeyboard
): Promise<void> {
  if (parts.length === 0) throw new Error("rich message: no parts");
  const raw = richRaw(ctx.api);
  const msg = ctx.callbackQuery?.message;
  const inlineId = ctx.callbackQuery?.inline_message_id;
  let start = 0;
  if (msg && canEditRichText(ctx)) {
    // Text/rich message: edit in place (pagination «ادامهٔ شعر» path).
    await raw.editMessageText({
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      rich_message: richInput(parts[0]),
      ...(parts.length === 1 ? { reply_markup: markupOf(keyboard) } : {}),
    });
    start = 1;
  } else if (!msg && inlineId && parts.length === 1) {
    // Shared inline card: edit the inline message itself.
    await raw.editMessageText({
      inline_message_id: inlineId,
      rich_message: richInput(parts[0]),
      reply_markup: markupOf(keyboard),
    });
    start = 1;
  }
  // Photo/media card (e.g. 🖼 کارت فال) or anything uneditable: fall
  // through and send every part as a NEW rich message.
  const chatId = ctx.chat?.id ?? msg?.chat.id;
  if (chatId === undefined) throw new Error("rich message: no chat id");
  for (let i = start; i < parts.length; i++) {
    await raw.sendRichMessage({
      chat_id: chatId,
      rich_message: richInput(parts[i]),
      ...(i === parts.length - 1 ? { reply_markup: markupOf(keyboard) } : {}),
    });
  }
}

/** Send one rich HTML message as a NEW message (never an edit). Throws on failure. */
async function sendRich(
  ctx: Context,
  html: string,
  keyboard?: InlineKeyboard
): Promise<void> {
  const chatId = ctx.chat?.id ?? ctx.callbackQuery?.message?.chat.id;
  if (chatId === undefined) throw new Error("rich message: no chat id");
  await richRaw(ctx.api).sendRichMessage({
    chat_id: chatId,
    rich_message: richInput(html),
    reply_markup: markupOf(keyboard),
  });
}

/** Single-part convenience wrapper around {@link editOrSendRichParts}. */
async function editOrSendRich(
  ctx: Context,
  html: string,
  keyboard?: InlineKeyboard
): Promise<void> {
  await editOrSendRichParts(ctx, [html], keyboard);
}

/* ------------------------------------------------------------------ */
/* Pure HTML builders (unit-tested in scripts/test-rich-ui.cjs)        */
/* ------------------------------------------------------------------ */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripHtmlTags(text: string): string {
  // Only known formatting tags (legacy embedded headers); a literal "<" in
  // verse text must survive to be escaped, not swallow everything to ">".
  return text.replace(
    /<\/?(b|i|u|s|a|br|p|strong|em|code|pre|blockquote|span|div)(\s[^>]*)?\/?>/gi,
    " "
  );
}

/**
 * Hemistich lines from Ganjoor poem text. `extractPoemsText` emits, per بیت,
 * `مصراع اول\n مصراع دوم\n \n`, so non-empty trimmed lines are مصراع‌ها in
 * order. Any embedded HTML (legacy headers) is stripped first.
 */
function verseLines(poemText: string): string[] {
  return stripHtmlTags(poemText)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

/** Pair consecutive مصراع‌ها into بیت rows; an odd last line gets an empty second cell. */
function pairVerses(lines: string[]): [string, string][] {
  const rows: [string, string][] = [];
  for (let i = 0; i < lines.length; i += 2) {
    rows.push([lines[i], lines[i + 1] ?? ""]);
  }
  return rows;
}

/** One بیت as a centered poetry paragraph (مصراع‌ها on separate lines). */
function coupletHtml([m1, m2]: [string, string]): string {
  const lines = m2
    ? `${escapeHtml(m1)}<br>${escapeHtml(m2)}`
    : escapeHtml(m1);
  return `<p align="center">${lines}</p>`;
}

/** Persian digits with thousands separators, for stats tables. */
function faNumber(n: number): string {
  return Math.round(n)
    .toLocaleString("en-US")
    .replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)] ?? d)
    .replace(/,/g, "٬");
}

/** Generic stats/list table: heading + optional intro + bordered striped table. */
function buildTableRichHtml(opts: {
  title: string;
  intro?: string;
  headers: string[];
  rows: string[][];
}): string {
  const head = opts.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("");
  const body = opts.rows
    .map(
      (row) =>
        `<tr>${row.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`
    )
    .join("");
  const intro = opts.intro ? `<p>${escapeHtml(opts.intro)}</p>` : "";
  return (
    `<h2>${escapeHtml(opts.title)}</h2>${intro}` +
    `<table bordered striped><tr>${head}</tr>${body}</table>`
  );
}

export type PoemRichOptions = {
  poetLabel: string;
  title: string;
  /** Ganjoor path, e.g. `/hafez/ghazal/sh1` (leading slash optional). */
  link: string;
  poemText: string;
  /** Overrides the default `شاعر — عنوان` heading (e.g. فال حافظ). */
  heading?: string;
  /** Kept for call-site compatibility; verses render as plain centered paragraphs. */
  blockquote?: boolean;
  /** Fal interpretation appended under the verses on the LAST page, same message. */
  interpretation?: string;
};

/**
 * Split بیت rows into pages: whole poem when it fits one page
 * (<= POEM_SINGLE_PAGE_MAX), otherwise balanced pages of at most
 * POEM_PAGE_COUPLETS (21 بیت -> 7+7+7, not 10+10+1).
 */
function paginateCouplets(
  rows: [string, string][]
): [string, string][][] {
  if (rows.length === 0) return [];
  if (rows.length <= POEM_SINGLE_PAGE_MAX) return [rows];
  const pageCount = Math.ceil(rows.length / POEM_PAGE_COUPLETS);
  const perPage = Math.ceil(rows.length / pageCount);
  const pages: [string, string][][] = [];
  for (let i = 0; i < rows.length; i += perPage) {
    pages.push(rows.slice(i, i + perPage));
  }
  return pages;
}

/** One random بیت from paired rows; `rng` injectable for tests. */
function pickRandomCouplet(
  rows: [string, string][],
  rng: () => number = Math.random
): [string, string] | null {
  if (rows.length === 0) return null;
  const idx = Math.min(rows.length - 1, Math.floor(rng() * rows.length));
  return rows[idx] ?? null;
}

export type PoemRichPage = {
  html: string;
  /** 0-based page index actually rendered (clamped). */
  page: number;
  totalPages: number;
  totalCouplets: number;
};

/**
 * One page of a poem: heading, «بخش X از Y» when paginated, then the page's
 * بیت‌ها as centered paragraphs (no table, no blockquote, no Ganjoor link —
 * the blue URL button under the message is the link). `null` when there is
 * no verse text, signalling the plain path.
 */
function buildPoemRichHtmlPage(
  opts: PoemRichOptions & { page?: number }
): PoemRichPage | null {
  const rows = pairVerses(verseLines(opts.poemText));
  if (rows.length === 0) return null;
  const pages = paginateCouplets(rows);
  const page = Math.min(Math.max(opts.page ?? 0, 0), pages.length - 1);
  const heading =
    opts.heading ??
    (opts.title ? `${opts.poetLabel} — ${opts.title}` : opts.poetLabel);
  const pageLabel =
    pages.length > 1
      ? `<p align="center">بخش ${faNumber(page + 1)} از ${faNumber(pages.length)}</p>`
      : "";
  const body = (pages[page] ?? []).map(coupletHtml).join("");
  const tafsir =
    opts.interpretation && page === pages.length - 1
      ? `<p align="center"><br></p><h3>🔮 تفسیر فال</h3>` +
        `<p>${escapeHtml(opts.interpretation.trim())}</p>`
      : "";
  return {
    html: `<h2>${escapeHtml(heading)}</h2>${pageLabel}${body}${tafsir}`,
    page,
    totalPages: pages.length,
    totalCouplets: rows.length,
  };
}

/** Every page's HTML (channel posts that send all parts at once). */
function buildPoemRichHtmlParts(opts: PoemRichOptions): string[] {
  const rows = pairVerses(verseLines(opts.poemText));
  const total = paginateCouplets(rows).length;
  const parts: string[] = [];
  for (let page = 0; page < total; page++) {
    const built = buildPoemRichHtmlPage({ ...opts, page });
    if (built) parts.push(built.html);
  }
  return parts;
}

/**
 * «بیت تصادفی» card: heading, the بیت in a blockquote, blank line, then
 * «شاعر: «نام کامل»» only. The source/section title is intentionally omitted:
 * long Ganjoor section headings sprawled under the بیت (2026-12-30),
 * and the full poem remains available through «خواندن کامل شعر».
 */
function buildRandomVerseRichHtml(opts: {
  couplet: [string, string];
  poetLabel: string;
  heading?: string;
}): string {
  return (
    `<h2>${escapeHtml(opts.heading ?? "بیت تصادفی")}</h2>` +
    `<blockquote>${coupletHtml(opts.couplet)}</blockquote>` +
    `<p align="center"><br></p>` +
    `<p align="center">شاعر: «${escapeHtml(fullPoetName(opts.poetLabel))}»</p>`
  );
}

/** Poet bio with a collapsible details block (open by default, tap to collapse). */
function buildBioRichHtml(opts: {
  poetLabel: string;
  bioText: string;
  wikiUrl: string;
}): string {
  return (
    `<h2>${escapeHtml(opts.poetLabel)}</h2>` +
    `<details open><summary>دربارهٔ ${escapeHtml(opts.poetLabel)}</summary>` +
    `<p>${escapeHtml(opts.bioText.trim())}</p></details>` +
    `<p><a href="${escapeHtml(opts.wikiUrl)}">ویکی‌پدیا</a></p>`
  );
}

/** Numbered works/poem list as a table (شماره | عنوان). */
function buildListRichHtml(opts: {
  title: string;
  items: string[];
  /** 1-based number of the first item on this page. */
  startIndex?: number;
  pageLabel?: string;
}): string {
  const start = opts.startIndex ?? 1;
  const toFa = faNumber;
  const rows = opts.items
    .map(
      (item, i) =>
        `<tr><td>${toFa(start + i)}</td><td>${escapeHtml(item.trim())}</td></tr>`
    )
    .join("");
  const page = opts.pageLabel ? `<p>${escapeHtml(opts.pageLabel)}</p>` : "";
  return (
    `<h2>${escapeHtml(opts.title)}</h2>${page}` +
    `<table bordered striped><tr><th>شماره</th><th>عنوان</th></tr>${rows}</table>`
  );
}

/** Two-column status table (e.g. daily-poem poet picker: شاعر | وضعیت). */
function buildStatusTableRichHtml(opts: {
  title: string;
  intro?: string;
  rows: { label: string; status: string }[];
}): string {
  const rows = opts.rows
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.label)}</td><td>${escapeHtml(r.status)}</td></tr>`
    )
    .join("");
  const intro = opts.intro ? `<p>${escapeHtml(opts.intro)}</p>` : "";
  return (
    `<h2>${escapeHtml(opts.title)}</h2>${intro}` +
    `<table bordered striped>${rows}</table>`
  );
}

export {
  buildBioRichHtml,
  buildListRichHtml,
  buildPoemRichHtmlPage,
  buildPoemRichHtmlParts,
  buildRandomVerseRichHtml,
  paginateCouplets,
  pickRandomCouplet,
  buildStatusTableRichHtml,
  buildTableRichHtml,
  coupletHtml,
  faNumber,
  editOrSendRich,
  editOrSendRichParts,
  escapeHtml,
  pairVerses,
  sendRich,
  sendRichPartsToChat,
  stripHtmlTags,
  verseLines,
  POEM_PAGE_COUPLETS,
  POEM_SINGLE_PAGE_MAX,
  RICH_MAX_CHARS,
  RICH_MAX_COUPLETS_PER_PART,
  RICH_MAX_ROWS_PER_PART,
  RICH_SAFE_CHARS,
};
