import { Bot, Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../services/analytics";
import { createPoemPageToken } from "../services/poem-nav-tokens";
import { primaryLabel, successLabel } from "./button-style";
import { canEditPlainText } from "./menu-delivery";
import {
  normalizeTelegramChunks,
  splitMessage,
  splitTelegramText,
  TELEGRAM_TEXT_SAFE_MAX,
} from "../utils/splitter";
import {
  buildPoemRichHtmlPage,
  buildPoemRichHtmlParts,
  editOrSendRichParts,
  escapeHtml,
  faNumber,
  paginateCouplets,
  pairVerses,
  sendRichPartsToChat,
  stripHtmlTags,
  verseLines,
} from "./rich-message";

/**
 * A poem ready for delivery in both forms: rich HTML parts (preferred,
 * centered بیت paragraphs, up to 32768 chars per message) and plain chunks
 * (the always-works fallback). Rich is attempted first; on ANY failure the
 * plain chunks are sent instead, so a poem always arrives.
 */
type PoemDelivery = {
  chunks: string[];
  richHtmlParts?: string[];
  poetLabel: string;
  title: string;
  link: string;
  /** Raw verse text; present => pagination («ادامهٔ شعر») can rebuild pages. */
  poemText?: string;
  heading?: string;
  /** Fal interpretation appended under verses on the last page (same message). */
  interpretation?: string;
  /** 0-based page this delivery renders. */
  page: number;
  totalPages: number;
};

/**
 * Builds both delivery forms for ONE page of a poem: rich بیت-paragraph HTML
 * plus plain chunks (header + this page's verses, split under Telegram's
 * 4096 limit). Long poems paginate (~10 بیت/page, see rich-message);
 * `replyPoem`/`sendPoemToChat` attach the «ادامهٔ شعر» button when
 * totalPages > 1. `poemText` is raw Ganjoor text (مصراع per line); any
 * legacy embedded HTML header is stripped so it cannot leak into verses.
 */
function buildPoemDelivery(opts: {
  poetLabel: string;
  title: string;
  link: string;
  poemText: string;
  heading?: string;
  blockquote?: boolean;
  useChunkSplit?: boolean;
  page?: number;
  interpretation?: string;
}): PoemDelivery {
  const poemText = stripHtmlTags(opts.poemText).trim();
  const richPage = buildPoemRichHtmlPage({ ...opts, poemText });
  const page = richPage?.page ?? 0;
  const totalPages = richPage?.totalPages ?? 1;

  const pages = paginateCouplets(pairVerses(verseLines(poemText)));
  const versesText = (pages[page] ?? [])
    .map(([m1, m2]) => (m2 ? `${m1}\n${m2}` : m1))
    .join("\n\n");
  const pageText =
    opts.interpretation && page === pages.length - 1
      ? `${versesText}\n\n🔮 تفسیر فال\n\n${opts.interpretation.trim()}`
      : versesText;
  const pageLabel =
    totalPages > 1
      ? `\n(بخش ${faNumber(page + 1)} از ${faNumber(totalPages)})`
      : "";
  const header = `<b>${escapeHtml(opts.poetLabel)}</b>\n<b>${escapeHtml(opts.title)}</b>${pageLabel}\n\n`;
  const bodyChunks = opts.useChunkSplit
    ? splitMessage(pageText, 150)
    : [pageText];
  const maxBodyLen = Math.max(1, TELEGRAM_TEXT_SAFE_MAX - header.length);
  const chunks = bodyChunks.flatMap((body) =>
    splitTelegramText(body, maxBodyLen).map((part) => header + escapeHtml(part))
  );
  return {
    chunks,
    richHtmlParts: richPage ? [richPage.html] : [],
    poetLabel: opts.poetLabel,
    title: opts.title,
    link: opts.link,
    poemText,
    heading: opts.heading,
    interpretation: opts.interpretation,
    page,
    totalPages,
  };
}

/** Rebuild a delivery for a specific page from its stored poem text. */
function deliveryForPage(delivery: PoemDelivery, page: number): PoemDelivery {
  if (!delivery.poemText) return delivery;
  return buildPoemDelivery({
    poetLabel: delivery.poetLabel,
    title: delivery.title,
    link: delivery.link,
    poemText: delivery.poemText,
    heading: delivery.heading,
    interpretation: delivery.interpretation,
    page,
  });
}

/**
 * Keyboard for one poem page: pagination row first (green «ادامهٔ شعر ⬇️»,
 * blue «بخش قبلی»), then the caller's base keyboard. The base rows are
 * stored in a page token so page turns re-attach them verbatim.
 */
async function keyboardForPage(
  delivery: PoemDelivery,
  baseKeyboard: InlineKeyboard,
  pageTokenId?: string
): Promise<InlineKeyboard> {
  if (delivery.totalPages <= 1) return baseKeyboard;
  const baseRows = JSON.parse(
    JSON.stringify(baseKeyboard.inline_keyboard)
  ) as unknown[][];
  const tokenId =
    pageTokenId ??
    (await createPoemPageToken({
      link: delivery.link,
      title: delivery.title,
      poetLabel: delivery.poetLabel,
      heading: delivery.heading,
      keyboard: baseRows,
    }));
  const kb = new InlineKeyboard();
  if (delivery.page > 0) {
    kb.text(primaryLabel("بخش قبلی ⬆️"), `pg:${tokenId}:${delivery.page - 1}`);
  }
  if (delivery.page < delivery.totalPages - 1) {
    kb.text(successLabel("ادامهٔ شعر ⬇️"), `pg:${tokenId}:${delivery.page + 1}`);
  }
  kb.row();
  kb.inline_keyboard.push(
    ...(baseRows as InlineKeyboard["inline_keyboard"])
  );
  return kb;
}

/**
 * Delivers poem HTML to the chat. From an inline callback, **edits** the triggering
 * message for the first chunk when it fits in one Telegram message; only sends **new**
 * messages when splitting is required (additional chunks). Without a callback (rare),
 * uses `reply` for the first chunk too.
 */
async function replyPoemChunks(
  ctx: Context,
  chunks: string[],
  keyboard: InlineKeyboard
): Promise<void> {
  chunks = normalizeTelegramChunks(chunks);
  const opts = { parse_mode: "HTML" as const };
  if (chunks.length === 0) return;

  // Only plain-text messages can be edited; photo/rich/inline callbacks
  // (e.g. «خواندن کامل شعر» under the fal image card) get new messages.
  const useEditFirst = canEditPlainText(ctx);

  if (chunks.length === 1) {
    if (useEditFirst) {
      await ctx.editMessageText(chunks[0], {
        ...opts,
        reply_markup: keyboard,
      });
    } else {
      await ctx.reply(chunks[0], {
        ...opts,
        reply_markup: keyboard,
      });
    }
    return;
  }

  if (useEditFirst) {
    await ctx.editMessageText(chunks[0], { ...opts });
  } else {
    await ctx.reply(chunks[0], { ...opts });
  }
  for (let i = 1; i < chunks.length - 1; i++) {
    await ctx.reply(chunks[i], opts);
  }
  await ctx.reply(chunks[chunks.length - 1], {
    ...opts,
    reply_markup: keyboard,
  });
}

/** Send poem chunks to a chat by id (e.g. scheduled broadcast). Keyboard only on the last chunk. */
async function sendPoemChunksToChat(
  bot: Bot,
  chatId: number | string,
  chunks: string[],
  keyboard: InlineKeyboard
): Promise<void> {
  chunks = normalizeTelegramChunks(chunks);
  const opts = { parse_mode: "HTML" as const };
  if (chunks.length === 0) return;
  if (chunks.length === 1) {
    await bot.api.sendMessage(chatId, chunks[0], {
      ...opts,
      reply_markup: keyboard,
    });
    return;
  }
  await bot.api.sendMessage(chatId, chunks[0], opts);
  for (let i = 1; i < chunks.length - 1; i++) {
    await bot.api.sendMessage(chatId, chunks[i], opts);
  }
  await bot.api.sendMessage(chatId, chunks[chunks.length - 1], {
    ...opts,
    reply_markup: keyboard,
  });
}

/** Rich-first poem reply with plain fallback (see PoemDelivery). */
async function replyPoem(
  ctx: Context,
  delivery: PoemDelivery,
  keyboard: InlineKeyboard,
  opts?: { page?: number; pageTokenId?: string; skipAnalytics?: boolean }
): Promise<void> {
  const pageDelivery = deliveryForPage(delivery, opts?.page ?? delivery.page);
  if (!opts?.skipAnalytics) {
    // Poet-tagged poem-view event for the admin panel's per-poet stats.
    const poet = pageDelivery.link.replace(/^\//, "").split("/")[0] ?? "";
    saveAnalyticsEvent(ctx, "poem_view", {
      poet,
      poetLabel: pageDelivery.poetLabel,
      title: pageDelivery.title,
      link: pageDelivery.link,
    });
  }
  const kb = await keyboardForPage(pageDelivery, keyboard, opts?.pageTokenId);
  if (pageDelivery.richHtmlParts && pageDelivery.richHtmlParts.length > 0) {
    try {
      await editOrSendRichParts(ctx, pageDelivery.richHtmlParts, kb);
      return;
    } catch (e) {
      console.warn("rich poem send failed, falling back to plain", e);
    }
  }
  await replyPoemChunks(ctx, pageDelivery.chunks, kb);
}

/**
 * Rich-first poem send to a chat id with plain fallback (scheduled
 * broadcasts, channels). Users get page 1 + «ادامهٔ شعر»; channel posts
 * (`allowPagination: false`) get every page as its own message, since
 * callback buttons there would try to edit the post.
 */
async function sendPoemToChat(
  bot: Bot,
  chatId: number | string,
  delivery: PoemDelivery,
  keyboard: InlineKeyboard,
  opts?: { allowPagination?: boolean }
): Promise<void> {
  const allowPagination = opts?.allowPagination ?? true;
  if (!allowPagination && delivery.poemText && delivery.totalPages > 1) {
    const parts = buildPoemRichHtmlParts({
      poetLabel: delivery.poetLabel,
      title: delivery.title,
      link: delivery.link,
      poemText: delivery.poemText,
      heading: delivery.heading,
      interpretation: delivery.interpretation,
    });
    if (parts.length > 0) {
      try {
        await sendRichPartsToChat(bot, chatId, parts, keyboard);
        return;
      } catch (e) {
        console.warn("rich poem send failed, falling back to plain", e);
      }
    }
    // Plain fallback for channels: every page's chunks in sequence.
    const allChunks: string[] = [];
    for (let page = 0; page < delivery.totalPages; page++) {
      allChunks.push(...deliveryForPage(delivery, page).chunks);
    }
    await sendPoemChunksToChat(bot, chatId, allChunks, keyboard);
    return;
  }
  const kb = await keyboardForPage(delivery, keyboard);
  if (delivery.richHtmlParts && delivery.richHtmlParts.length > 0) {
    try {
      await sendRichPartsToChat(bot, chatId, delivery.richHtmlParts, kb);
      return;
    } catch (e) {
      console.warn("rich poem send failed, falling back to plain", e);
    }
  }
  await sendPoemChunksToChat(bot, chatId, delivery.chunks, kb);
}

export {
  buildPoemDelivery,
  deliveryForPage,
  keyboardForPage,
  replyPoem,
  replyPoemChunks,
  sendPoemChunksToChat,
  sendPoemToChat,
  type PoemDelivery,
};
