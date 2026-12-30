import { Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../services/analytics";
import { createPoemPageToken } from "../services/poem-nav-tokens";
import PersianPoemsTelegramBot from "../services/telegram-bot";
import { primaryLabel, successLabel } from "./button-style";
import { loadPoemBodyByGanjoorLink } from "./load-ganjoor-poem";
import { shareAttribution, truncateShareHeading } from "./poem-display";
import { fullPoetName, POET_POOL } from "./poet-pool";
import { derivePoemTitle } from "./poem-titles";
import {
  falInterpretationForLink,
  falInterpretationForNumber,
  ghazalNumberFromLink,
} from "./fal-interpretation";
import {
  cardCacheKey,
  getCachedCardFileId,
  listCachedFalCardNumbers,
} from "../services/image-cards";
import {
  CARD_LAYOUT_VERSION,
  DEFAULT_CARD_THEME,
} from "./image-card";
import { faNumber } from "./rich-message";
import { isSponsorMember } from "./sponsor-gate";
import {
  falKeyForUser,
  pickAndRecordFal,
  recordFal,
} from "../services/fal-history";
import { pickRandomPoemFromPool } from "./random-poem";
import {
  coupletHtml,
  escapeHtml,
  pairVerses,
  pickRandomCouplet,
  verseLines,
} from "./rich-message";

/**
 * Inline mode: «ارسال برای دوستان» uses switch_inline_query with a compact
 * reference (`poem:<ganjoor-path>` / `beyt:<ganjoor-path>:<coupletIndex>`),
 * so the shared message carries colored buttons + «از ربات شعر فارسی»
 * attribution instead of a bare link. Requires BotFather /setinline;
 * until then share buttons fall back to rich t.me/share/url text
 * (see poem-display.addShareButton + bot-identity.detectInlineSupport).
 *
 * Empty query (the bot username in any chat) offers ONLY two
 * results (2026-12-30): 🎲 بیت تصادفی and the 🔮 fal PHOTO
 * card — no fal text card, no شعر روزانه invite.
 * Sharing a fal (fal:/falimg:) offers ONLY the photo card — its caption
 * carries the text — falling back to the text card only when that
 * ghazal's card file_id is not cached yet (see listCachedFalCardNumbers).
 *
 * iOS workaround (2026-12-30): Telegram iOS ignores
 * title/description on InlineQueryResultCachedPhoto, so the fal row was
 * blank beside the thumbnail. The fal result is therefore an ARTICLE
 * (title/description always render) whose placeholder message carries
 * the fal text + buttons; on chosen_inline_result the bot swaps it to
 * the photo via editMessageMedia. Needs BotFather /setinlinefeedback
 * 100%; with feedback off the placeholder still reads fine (not broken).
 */

const ATTRIBUTION_HTML = (botUsername: string) =>
  `<p align="center">📜 از ربات شعر فارسی<br><a href="https://t.me/${escapeHtml(botUsername)}">@${escapeHtml(botUsername)}</a></p>`;

function deepLink(botUsername: string, payload: string): string {
  return `https://t.me/${botUsername}?start=${payload}`;
}

/** Buttons under every shared message. */
function sharedKeyboard(opts: {
  botUsername: string;
  /** /start payload for «خواندن کامل در ربات» (token id payload `t_<id>`). */
  fullPayload?: string;
  ganjoorLink?: string;
}): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (opts.fullPayload) {
    kb.url(
      primaryLabel("خواندن کامل در ربات"),
      deepLink(opts.botUsername, opts.fullPayload)
    ).row();
  }
  if (opts.ganjoorLink) {
    kb.url(
      primaryLabel("مطالعه در گنجور"),
      `https://ganjoor.net${opts.ganjoorLink}`
    ).row();
  }
  kb.url(
    successLabel("🎲 بیت تصادفی"),
    deepLink(opts.botUsername, "beyt")
  );
  return kb;
}

/**
 * Rich HTML for a shared poem excerpt (first ~4 بیت) or a single بیت.
 * Layout (feedback, 2026-12-30): heading (بیت تصادفی / truncated
 * poem title, never the poet), verses, blank line, «شاعر: «نام کامل»» only,
 * blank line, bot attribution + @id. بیت cards never carry the source or
 * section title, however short or long it is.
 */
function buildSharedPoemRichHtml(opts: {
  poetLabel: string;
  title: string;
  couplets: [string, string][];
  botUsername: string;
  heading?: string;
  /** Fal share: full interpretation appended in the same card. */
  interpretation?: string;
}): string {
  const heading = opts.heading
    ?? (truncateShareHeading(opts.title) || "شعر فارسی");
  const body = opts.couplets.map(coupletHtml).join("");
  const spacer = `<p align="center"><br></p>`;
  const poetLine =
    `<p align="center">شاعر: «${escapeHtml(fullPoetName(opts.poetLabel))}»</p>`;
  const tafsir = opts.interpretation
    ? `${spacer}<h3>🔮 تفسیر فال</h3><p>${escapeHtml(opts.interpretation.trim())}</p>`
    : "";
  return (
    `<h2>${escapeHtml(heading)}</h2>${body}${spacer}${poetLine}${tafsir}${spacer}` +
    ATTRIBUTION_HTML(opts.botUsername)
  );
}

type InlineArticle = {
  type: "article";
  id: string;
  title: string;
  description?: string;
  input_message_content: {
    rich_message: { html: string; is_rtl: boolean; skip_entity_detection: boolean };
  };
  reply_markup: { inline_keyboard: unknown[][] };
  /** Internal only: plain-HTML twin used if Telegram rejects rich inline content. */
  plainHtml: string;
};

/** Plain Bot-API HTML twin of the rich shared card (fallback path). */
function richHtmlToPlainHtml(html: string): string {
  return html
    .replace(/<h2>(.*?)<\/h2>/g, "<b>$1</b>\n\n")
    .replace(/<h3>(.*?)<\/h3>/g, "<b>$1</b>\n\n")
    .replace(/<p[^>]*>/g, "")
    .replace(/<\/p>/g, "\n\n")
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function article(
  id: string,
  title: string,
  description: string,
  html: string,
  keyboard: InlineKeyboard
): InlineArticle {
  return {
    type: "article",
    id,
    title,
    description,
    input_message_content: {
      rich_message: { html, is_rtl: true, skip_entity_detection: true },
    },
    reply_markup: { inline_keyboard: keyboard.inline_keyboard },
    plainHtml: richHtmlToPlainHtml(html),
  };
}

type InlinePhoto = {
  type: "photo";
  id: string;
  photo_file_id: string;
  title: string;
  description?: string;
  caption: string;
  parse_mode: "HTML";
  reply_markup: { inline_keyboard: unknown[][] };
};

type InlineResult = InlineArticle | InlinePhoto;

function isPhoto(r: InlineResult): r is InlinePhoto {
  return r.type === "photo";
}

/** Caption under the shared fal image card (photo shares like text). */
function buildFalPhotoCaption(opts: {
  ghazalNumber: number;
  firstCouplet: [string, string];
  /** Optional second بیت, shown when the caption budget allows. */
  secondCouplet?: [string, string];
  interpretation?: string;
  botUsername: string;
}): string {
  // The photo is the ONLY shared fal option, so the caption carries the
  // text: first two بیت + as much interpretation as fits Telegram's
  // 1024-char caption limit, then poet + attribution.
  const head =
    `🔮 <b>فال حافظ — غزل شمارهٔ ${faNumber(opts.ghazalNumber)}</b>\n\n` +
    `${escapeHtml(opts.firstCouplet.filter(Boolean).join("\n"))}\n`;
  const second = opts.secondCouplet?.filter(Boolean).join("\n");
  const tail =
    `\nشاعر: «حافظ شیرازی»\n\n📜 از ربات شعر فارسی\n@${escapeHtml(opts.botUsername)}`;
  let tafsir = (opts.interpretation ?? "").trim();
  const budget =
    1024 - head.length - (second ? second.length + 1 : 0) - tail.length - 16;
  if (tafsir.length > budget) {
    tafsir = budget > 40 ? `${tafsir.slice(0, budget - 1).trimEnd()}…` : "";
  }
  return (
    head +
    (second ? `${escapeHtml(second)}\n` : "") +
    (tafsir ? `\nتفسیر فال: ${escapeHtml(tafsir)}\n` : "") +
    tail
  ).slice(0, 1024);
}

/**
 * Title + description shown beside the fal photo thumbnail in the inline
 * results list (2026-12-30: «کنار فال باید توضیح باشد» —
 * the row was blank next to the thumbnail). Both fields are supported
 * by InlineQueryResultCachedPhoto in grammY's types.
 */
function falPhotoResultMeta(opts: {
  ghazalNumber: number;
  firstCouplet: [string, string];
}): { title: string; description: string } {
  return {
    title: `🔮 فال حافظ — غزل شمارهٔ ${faNumber(opts.ghazalNumber)}`,
    description:
      opts.firstCouplet.filter(Boolean).join(" / ") ||
      "غزل و تفسیر فال حافظ",
  };
}

function falPhotoKeyboard(botUsername: string, fullPayload: string): InlineKeyboard {
  return new InlineKeyboard()
    .url(primaryLabel("خواندن کامل در ربات"), deepLink(botUsername, fullPayload))
    .row()
    .url(successLabel("🔮 فال دیگر"), deepLink(botUsername, "fal"))
    .url(successLabel("🎲 بیت تصادفی"), deepLink(botUsername, "beyt"));
}

/**
 * Fal ARTICLE result (iOS title/description workaround, see header):
 * article rows always show title + description, unlike cached-photo
 * rows on iOS. The placeholder message is a real fal card (first two
 * بیت + interpretation + attribution + colored buttons), so it stays
 * presentable even when inline feedback is off in BotFather; when
 * feedback is on, handleChosenInlineResult swaps it to the photo.
 * Null when the card file_id is not cached yet and `requireCachedCard`
 * (share path) — callers fall back to the text card rather than
 * uploading anywhere unasked. The empty-query fal passes
 * requireCachedCard:false: with per-person non-repeating fal the
 * cached set (a handful) exhausts fast, so any unseen ghazal is
 * offered; its placeholder text card simply stays when no photo
 * file_id exists yet (chosen handler edits the full fal text in).
 */
async function falArticleResult(opts: {
  ghazalNumber: number;
  link: string;
  rows: [string, string][];
  botUsername: string;
  fullPayload: string;
  requireCachedCard?: boolean;
}): Promise<InlineArticle | null> {
  if (!opts.rows[0]) return null;
  if (opts.requireCachedCard !== false) {
    const fileId = await getCachedCardFileId(
      cardCacheKey({
        type: "fal",
        link: opts.link,
        theme: DEFAULT_CARD_THEME,
        version: CARD_LAYOUT_VERSION,
      })
    );
    if (!fileId) return null;
  }
  const meta = falPhotoResultMeta({
    ghazalNumber: opts.ghazalNumber,
    firstCouplet: opts.rows[0],
  });
  return article(
    `falphoto-${opts.ghazalNumber}-${opts.fullPayload}`,
    meta.title,
    meta.description,
    buildSharedPoemRichHtml({
      poetLabel: "حافظ",
      title: meta.title,
      couplets: opts.rows.slice(0, 2),
      botUsername: opts.botUsername,
      heading: `فال حافظ — غزل شمارهٔ ${faNumber(opts.ghazalNumber)}`,
      interpretation:
        falInterpretationForNumber(opts.ghazalNumber) ?? undefined,
    }),
    falPhotoKeyboard(opts.botUsername, opts.fullPayload)
  );
}

/** Parse a fal article result_id back to ghazal number + /start payload. */
function parseFalPhotoResultId(
  resultId: string
): { ghazalNumber: number; fullPayload: string } | null {
  const m = resultId.match(/^falphoto-(\d{1,3})-(.+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (n < 1 || n > 495) return null;
  return { ghazalNumber: n, fullPayload: m[2] };
}

type ChosenInlineApi = {
  editMessageMediaInline: (
    inlineMessageId: string,
    media: Record<string, unknown>,
    other?: Record<string, unknown>
  ) => Promise<unknown>;
  editMessageTextInline: (
    inlineMessageId: string,
    text: string,
    other?: Record<string, unknown>
  ) => Promise<unknown>;
};

/**
 * chosen_inline_result for a fal article: replace the placeholder text
 * message with the fal PHOTO (cached file_id) + caption + buttons.
 * Requires BotFather /setinlinefeedback 100% — without it this update
 * never arrives and the placeholder simply stays (graceful). If the
 * media edit is rejected, fall back to editing in the full fal text.
 */
async function handleChosenInlineResult(
  ctx: Context,
  api: ChosenInlineApi = PersianPoemsTelegramBot.bot.api as never
): Promise<void> {
  const chosen = ctx.chosenInlineResult;
  if (!chosen) return;
  const parsed = parseFalPhotoResultId(chosen.result_id);
  saveAnalyticsEvent(ctx, "chosen_inline_result", {
    resultId: chosen.result_id.slice(0, 60),
    ghazalNumber: parsed?.ghazalNumber,
    hasInlineMessageId: Boolean(chosen.inline_message_id),
  });
  if (!parsed || !chosen.inline_message_id) return;
  const { ghazalNumber: n, fullPayload } = parsed;
  // Non-repeating fal: a chosen fal counts as received by this person.
  if (chosen.from?.id) {
    await recordFal(falKeyForUser(chosen.from.id), n, "inline_chosen");
  }
  const link = `/hafez/ghazal/sh${n}`;
  const botUsername = ctx.me?.username ?? process.env.BOT_USERNAME ?? "YourBotUsername";
  const keyboard = falPhotoKeyboard(botUsername, fullPayload);
  try {
    const [fileId, poemText] = await Promise.all([
      getCachedCardFileId(
        cardCacheKey({
          type: "fal",
          link,
          theme: DEFAULT_CARD_THEME,
          version: CARD_LAYOUT_VERSION,
        })
      ),
      loadPoemBodyByGanjoorLink(link),
    ]);
    const rows = pairVerses(verseLines(poemText));
    if (!rows[0]) return;
    if (!fileId) throw new Error("fal card file_id no longer cached");
    await api.editMessageMediaInline(
      chosen.inline_message_id,
      {
        type: "photo",
        media: fileId,
        caption: buildFalPhotoCaption({
          ghazalNumber: n,
          firstCouplet: rows[0],
          secondCouplet: rows[1],
          interpretation: falInterpretationForNumber(n) ?? undefined,
          botUsername,
        }),
        parse_mode: "HTML",
      },
      { reply_markup: { inline_keyboard: keyboard.inline_keyboard } }
    );
    console.log(`inline fal article swapped to photo: ghazal ${n}`);
  } catch (mediaErr) {
    console.warn(
      `inline fal media swap failed (ghazal ${n}); editing full fal text in`,
      mediaErr instanceof Error ? mediaErr.message : mediaErr
    );
    try {
      const poemText = await loadPoemBodyByGanjoorLink(link);
      const rows = pairVerses(verseLines(poemText));
      const html = buildSharedPoemRichHtml({
        poetLabel: "حافظ",
        title: `فال حافظ — غزل شمارهٔ ${faNumber(n)}`,
        couplets: rows,
        botUsername,
        heading: `فال حافظ — غزل شمارهٔ ${faNumber(n)}`,
        interpretation: falInterpretationForNumber(n) ?? undefined,
      });
      await api.editMessageTextInline(
        chosen.inline_message_id,
        richHtmlToPlainHtml(html),
        {
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
          reply_markup: { inline_keyboard: keyboard.inline_keyboard },
        }
      );
    } catch (textErr) {
      console.warn(
        "inline fal text fallback also failed; placeholder stays",
        textErr instanceof Error ? textErr.message : textErr
      );
    }
  }
}

/** Strip internal fields for the rich answer; plain twin for the fallback. */
function toRichResults(results: InlineResult[]): unknown[] {
  return results.map((r) => {
    if (isPhoto(r)) return r;
    const { plainHtml: _plain, ...rest } = r;
    return rest;
  });
}

function toPlainResults(results: InlineResult[]): unknown[] {
  return results.map((r) => {
    if (isPhoto(r)) return r;
    return {
    type: r.type,
    id: r.id,
    title: r.title,
    description: r.description,
    input_message_content: {
      message_text: r.plainHtml,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    },
    reply_markup: r.reply_markup,
    };
  });
}

function poetLabelForLink(link: string): string {
  const author = link.replace(/^\//, "").split("/")[0];
  return POET_POOL.find((p) => p.author === author)?.labelFa ?? author ?? "";
}

/**
 * Results for share references: `poem:<path>`, `beyt:<path>:<index>`,
 * `fal:<path>` / `falimg:<ghazalNumber>` (photo card only; text card
 * solely as the not-yet-cached fallback).
 */
async function sharedPoemResults(
  query: string,
  botUsername: string
): Promise<InlineResult[] | null> {
  const beytMatch = query.match(/^beyt:(\/\S+):(\d+)$/);
  const poemMatch = query.match(/^poem:(\/\S+)$/);
  const falMatch = query.match(/^fal:(\/\S+)$/);
  const falImgMatch = query.match(/^falimg:(\d{1,3})$/);
  const falImgNumber = falImgMatch ? Number(falImgMatch[1]) : null;
  const link =
    beytMatch?.[1] ??
    poemMatch?.[1] ??
    falMatch?.[1] ??
    (falImgNumber ? `/hafez/ghazal/sh${falImgNumber}` : undefined);
  if (!link) return null;
  const poemText = await loadPoemBodyByGanjoorLink(link);
  const rows = pairVerses(verseLines(poemText));
  if (rows.length === 0) return null;
  const poetLabel = poetLabelForLink(link);
  const title = derivePoemTitle(poemText);
  const tokenId = await createPoemPageToken({ link, title, poetLabel });
  const keyboard = sharedKeyboard({
    botUsername,
    fullPayload: `t_${tokenId}`,
    ganjoorLink: link,
  });
  if (beytMatch) {
    const idx = Math.min(Number(beytMatch[2]), rows.length - 1);
    const couplet = rows[idx];
    if (!couplet) return null;
    return [article(
      `beyt-${tokenId}`,
      `بیت از ${poetLabel}`,
      couplet.filter(Boolean).join(" / "),
      buildSharedPoemRichHtml({
        poetLabel,
        title,
        couplets: [couplet],
        botUsername,
        heading: "بیت تصادفی",
      }),
      keyboard
    )];
  }
  if (falMatch || falImgMatch) {
    // Shared fal = ONE card with the FULL ghazal + interpretation.
    const interpretation = falInterpretationForLink(link) ?? undefined;
    const n = ghazalNumberFromLink(link);
    const textCard = article(
      `fal-${tokenId}`,
      "🔮 فال حافظ (متن)",
      rows[0]?.filter(Boolean).join(" / ") ?? "",
      buildSharedPoemRichHtml({
        poetLabel,
        title,
        couplets: rows,
        botUsername,
        heading: n ? `فال حافظ — غزل شمارهٔ ${n}` : "فال حافظ",
        interpretation,
      }),
      keyboard
    );
    const photo =
      n && rows[0]
        ? await falArticleResult({
            ghazalNumber: n,
            link,
            rows,
            botUsername,
            fullPayload: `t_${tokenId}`,
          })
        : null;
    // Sharing a fal = ONLY the photo card (article placeholder swapped
    // to the photo on chosen_inline_result; caption carries the text).
    // Text card is solely the fallback when this ghazal's card file_id
    // is not cached yet (it caches when someone taps 🖼 in the bot).
    return photo ? [photo] : [textCard];
  }
  return [article(
    `poem-${tokenId}`,
    `شعر از ${poetLabel}`,
    rows[0]?.filter(Boolean).join(" / ") ?? "",
    buildSharedPoemRichHtml({
      poetLabel,
      title,
      couplets: rows.slice(0, 4),
      botUsername,
    }),
    keyboard
  )];
}


/**
 * An ACTUAL random fal for the empty inline query («ما فقط
 * گزینه عکس و بیت تصادفی رو لازم داریم»), non-repeating per person:
 * the offer itself is recorded (`inline_offer`) so the same ghazal is
 * not offered again and again. Cached-card ghazals are preferred so
 * the article swaps to the PHOTO on chosen; once those are exhausted
 * for this person, any unseen ghazal is offered and its placeholder
 * text card stays (full fal text edited in on chosen).
 */
async function inlineFalResults(
  botUsername: string,
  userId?: number
): Promise<InlineResult[]> {
  const cached = await listCachedFalCardNumbers(
    CARD_LAYOUT_VERSION,
    DEFAULT_CARD_THEME
  );
  const n = userId
    ? await pickAndRecordFal(falKeyForUser(userId), "inline_offer", {
        prefer: cached,
      })
    : cached.length > 0
      ? cached[Math.floor(Math.random() * cached.length)]
      : 1 + Math.floor(Math.random() * 495);
  const link = `/hafez/ghazal/sh${n}`;
  const poemText = await loadPoemBodyByGanjoorLink(link);
  const rows = pairVerses(verseLines(poemText));
  if (rows.length === 0 || !rows[0]) return [];
  const tokenId = await createPoemPageToken({
    link,
    title: `غزل شمارهٔ ${faNumber(n)}`,
    poetLabel: "حافظ",
  });
  const photo = await falArticleResult({
    ghazalNumber: n,
    link,
    rows,
    botUsername,
    fullPayload: `t_${tokenId}`,
    requireCachedCard: false,
  });
  return photo ? [photo] : [];
}

/** Empty query: ONLY 🎲 بیت تصادفی (live) + 🔮 fal card. */
async function emptyQueryResults(
  botUsername: string,
  userId?: number
): Promise<InlineResult[]> {
  const results: InlineResult[] = [];
  try {
    const picked = await pickRandomPoemFromPool();
    const couplet = picked
      ? pickRandomCouplet(pairVerses(verseLines(picked.poemText)))
      : null;
    if (picked && couplet) {
      const tokenId = await createPoemPageToken({
        link: picked.poem.link,
        title: picked.poem.title,
        poetLabel: picked.poem.poetLabel,
      });
      results.push(
        article(
          `beyt-random-${tokenId}`,
          "🎲 بیت تصادفی",
          couplet.filter(Boolean).join(" / "),
          buildSharedPoemRichHtml({
            poetLabel: picked.poem.poetLabel,
            title: picked.poem.title,
            couplets: [couplet],
            botUsername,
            heading: "بیت تصادفی",
          }),
          sharedKeyboard({
            botUsername,
            fullPayload: `t_${tokenId}`,
            ganjoorLink: picked.poem.link,
          })
        )
      );
    }
  } catch (e) {
    console.warn("inline: random verse for empty query failed", e);
  }
  if (results.length === 0) {
    results.push(
      article(
        "beyt-invite",
        "🎲 بیت تصادفی",
        "یک بیت از حافظ، مولانا، سعدی و…",
        `<h2>بیت تصادفی</h2><p align="center">برای گرفتن یک بیت تصادفی، دکمهٔ زیر را بزنید.</p><p align="center"><br></p>${ATTRIBUTION_HTML(botUsername)}`,
        sharedKeyboard({ botUsername })
      )
    );
  }
  try {
    results.push(...(await inlineFalResults(botUsername, userId)));
  } catch (e) {
    console.warn("inline: fal photo for empty query failed", e);
  }
  return results;
}

function addInlineQueryHandler(): void {
  // Swap fal article placeholders to the photo once chosen. Needs
  // BotFather /setinlinefeedback 100%; chosen_inline_result is already
  // in allowed_updates (telegram-bot/index.ts).
  PersianPoemsTelegramBot.bot?.on("chosen_inline_result", async (ctx: Context) => {
    try {
      await handleChosenInlineResult(ctx);
    } catch (e) {
      console.error("chosen_inline_result handler failed", e);
    }
  });
  PersianPoemsTelegramBot.bot?.inlineQuery(/.*/, async (ctx: Context) => {
    const query = (ctx.inlineQuery?.query ?? "").trim();
    const botUsername = ctx.me?.username ?? process.env.BOT_USERNAME ?? "YourBotUsername";
    console.log(
      `inline query received: ${query ? query.slice(0, 60) : "(empty)"}`
    );
    saveAnalyticsEvent(ctx, "inline_query", { query: query.slice(0, 80) });
    // Sponsor forced join: non-members get no results, just a button
    // into the bot where the join gate explains itself.
    if (!(await isSponsorMember(ctx.from?.id))) {
      saveAnalyticsEvent(ctx, "sponsor_gate_inline");
      await ctx
        .answerInlineQuery([], {
          cache_time: 0,
          is_personal: true,
          switch_pm_text: "📢 اول عضو کانال اسپانسر شو",
          switch_pm_parameter: "sponsor",
        } as never)
        .catch(() => undefined);
      return;
    }
    try {
      const shared =
        query.startsWith("poem:") ||
        query.startsWith("beyt:") ||
        query.startsWith("fal:") ||
        query.startsWith("falimg:")
          ? await sharedPoemResults(query, botUsername)
          : null;
      const results =
        shared ?? (await emptyQueryResults(botUsername, ctx.from?.id));
      // cache_time 0 + is_personal on EVERY answer: a cached (300s)
      // shared result served stale rows without the fal photo
      // title/description beside the thumbnail (2026-12-30).
      const answerOpts = { cache_time: 0, is_personal: true };
      try {
        await ctx.answerInlineQuery(toRichResults(results) as never, answerOpts);
        console.log(`inline query answered: ${results.length} rich result(s)`);
      } catch (richErr) {
        const description =
          richErr && typeof richErr === "object" && "description" in richErr
            ? String((richErr as { description?: unknown }).description ?? "")
            : String(richErr);
        console.warn(
          `inline rich answer rejected (${description}); retrying plain HTML`
        );
        await ctx.answerInlineQuery(
          toPlainResults(results) as never,
          answerOpts
        );
        console.log(`inline query answered: ${results.length} plain result(s)`);
      }
    } catch (e) {
      const description =
        e && typeof e === "object" && "description" in e
          ? String((e as { description?: unknown }).description ?? "")
          : "";
      console.error("inline query failed", description || e);
      await ctx
        .answerInlineQuery([], { cache_time: 0, is_personal: true })
        .catch(() => undefined);
    }
  });
}

export {
  addInlineQueryHandler,
  buildFalPhotoCaption,
  buildSharedPoemRichHtml,
  falPhotoResultMeta,
  parseFalPhotoResultId,
  handleChosenInlineResult,
  deepLink,
  richHtmlToPlainHtml,
  shareAttribution,
  sharedKeyboard,
  toPlainResults,
  toRichResults,
};
