import { Context, InlineKeyboard, InputFile } from "grammy";
import { saveAnalyticsEvent } from "../services/analytics";
import {
  getFavorite,
  listFavorites,
  removeFavorite,
  toggleFavorite,
  type FavoriteItem,
  type FavoriteType,
} from "../services/favorites";
import {
  cardCacheKey,
  getCachedCardFileId,
  saveCachedCardFileId,
} from "../services/image-cards";
import {
  createPoemPageToken,
  PoemNavToken,
} from "../services/poem-nav-tokens";
import PersianPoemsTelegramBot from "../services/telegram-bot";
import { dangerLabel, primaryLabel, successLabel } from "./button-style";
import {
  CARD_LAYOUT_VERSION,
  DEFAULT_CARD_THEME,
  renderCardPng,
} from "./image-card";
import {
  falInterpretationForLink,
  ghazalNumberFromLink,
} from "./fal-interpretation";
import { loadPoemBodyByGanjoorLink } from "./load-ganjoor-poem";
import { MAIN_MENU_BACK_CALLBACK } from "./main-menu-keyboard";
import {
  addFavoriteCardRow,
  addShareButton,
  buildPoemActionKeyboard,
  prepareFavoriteCardRow,
} from "./poem-display";
import { fullPoetName } from "./poet-pool";
import {
  buildRandomVerseRichHtml,
  editOrSendRich,
  escapeHtml,
  faNumber,
  pairVerses,
  verseLines,
} from "./rich-message";
import { buildPoemDelivery, replyPoem } from "./send-poem-message";
import { editMessageOrReply } from "./menu-delivery";

/**
 * Handlers for the ❤️ علاقه‌مندی / 🖼 کارت تصویری buttons (action tokens in
 * poem_nav_tokens) plus the «علاقه‌مندی‌های من» list. Favorite state is
 * per tapping user, so it works identically in private chats and groups;
 * toggling edits only the button label on the shared message.
 */

type ActionToken = {
  actionType: FavoriteType;
  link: string;
  title: string;
  poetLabel: string;
  beytIndex?: number;
  snippet?: string;
};

async function loadActionToken(id: string): Promise<ActionToken | null> {
  const token = await PoemNavToken.findById(id).lean<Record<string, unknown>>();
  if (!token?.link || !token?.actionType) return null;
  return {
    actionType: token.actionType as FavoriteType,
    link: String(token.link),
    title: String(token.title ?? ""),
    poetLabel: String(token.poetLabel ?? ""),
    beytIndex:
      typeof token.beytIndex === "number" ? token.beytIndex : undefined,
    snippet: typeof token.snippet === "string" ? token.snippet : undefined,
  };
}

/** First couplet text as a snippet when the button carried none. */
async function snippetFor(token: ActionToken): Promise<string | undefined> {
  if (token.snippet) return token.snippet;
  try {
    const rows = pairVerses(
      verseLines(await loadPoemBodyByGanjoorLink(token.link))
    );
    const row =
      token.actionType === "beyt"
        ? rows[token.beytIndex ?? 0] ?? rows[0]
        : rows[0];
    return row?.filter(Boolean).join(" / ");
  } catch {
    return undefined;
  }
}

/** Flip the ❤️/🤍 label on the message that was tapped (best-effort). */
async function refreshFavoriteButton(
  ctx: Context,
  tokenId: string,
  favorited: boolean
): Promise<void> {
  const markup = ctx.callbackQuery?.message?.reply_markup;
  if (!markup) return;
  const rows = markup.inline_keyboard.map((row) =>
    row.map((button) => {
      const data = (button as { callback_data?: string }).callback_data;
      if (data !== `fav:${tokenId}`) return button;
      return {
        text: favorited ? "❤️ علاقه‌مندی" : "🤍 علاقه‌مندی",
        callback_data: data,
        style: favorited ? "success" : "primary",
      };
    })
  );
  try {
    await ctx.editMessageReplyMarkup({
      reply_markup: { inline_keyboard: rows as never },
    });
  } catch {
    // Message may be too old / not editable; the toast already confirmed.
  }
}

async function handleFavoriteToggle(
  ctx: Context,
  tokenId: string
): Promise<void> {
  const userId = ctx.from?.id;
  const token = await loadActionToken(tokenId);
  if (!userId || !token) {
    await ctx.answerCallbackQuery({
      text: "این دکمه منقضی شده؛ شعر را دوباره باز کنید. 🌿",
    });
    return;
  }
  const snippet = await snippetFor(token);
  const state = await toggleFavorite({
    userId,
    type: token.actionType,
    link: token.link,
    title: token.title,
    poetLabel: token.poetLabel,
    beytIndex: token.beytIndex,
    snippet,
  });
  saveAnalyticsEvent(ctx, `favorite_${state}`, {
    type: token.actionType,
    link: token.link,
  });
  await ctx.answerCallbackQuery({
    text:
      state === "added"
        ? "❤️ به علاقه‌مندی‌ها اضافه شد."
        : "از علاقه‌مندی‌ها حذف شد.",
  });
  await refreshFavoriteButton(ctx, tokenId, state === "added");
}

/* ------------------------------------------------------------------ */
/* کارت تصویری فال حافظ (فقط فال — نه بیت تصادفی / شعر)                 */
/* ------------------------------------------------------------------ */

/** First two بیت of the fal ghazal (4 مصراع lines). */
async function cardLines(token: ActionToken): Promise<string[]> {
  const rows = pairVerses(
    verseLines(await loadPoemBodyByGanjoorLink(token.link))
  );
  if (rows.length === 0) throw new Error("card: empty poem");
  return rows.slice(0, 2).flatMap((r) => r.filter(Boolean));
}

function isFalCardToken(token: ActionToken | null): token is ActionToken {
  return Boolean(
    token && token.actionType === "fal" && ghazalNumberFromLink(token.link)
  );
}

/** 🖼 sends the paper («کاغذ کهنه») card directly — no theme picker. */
async function handleCardButton(
  ctx: Context,
  tokenId: string
): Promise<void> {
  await handleCardRender(ctx, tokenId);
}

async function handleCardRender(
  ctx: Context,
  tokenId: string
): Promise<void> {
  const theme = DEFAULT_CARD_THEME;
  const token = await loadActionToken(tokenId);
  if (!isFalCardToken(token)) {
    await ctx.answerCallbackQuery({
      text: "کارت تصویری فقط برای فال حافظ است. 🔮",
    });
    return;
  }
  const ghazalNumber = ghazalNumberFromLink(token.link) ?? 0;
  const interpretation = falInterpretationForLink(token.link) ?? "";
  await ctx.answerCallbackQuery({ text: "در حال ساخت کارت فال… 🖼" });
  saveAnalyticsEvent(ctx, "image_card", { type: "fal", theme, ghazalNumber });

  const lines = await cardLines(token);
  const caption =
    `🔮 فال حافظ — غزل شمارهٔ ${faNumber(ghazalNumber)}\n\n` +
    `${lines.join("\n")}\n\n` +
    (interpretation ? `تفسیر فال:\n${interpretation}\n\n` : "") +
    `شاعر: «حافظ شیرازی»\n\n` +
    `📜 از ربات شعر فارسی\n@${ctx.me?.username ?? process.env.BOT_USERNAME ?? "YourBotUsername"}`;

  const fullTokenId = await createPoemPageToken({
    link: token.link,
    title: token.title,
    poetLabel: token.poetLabel,
  });
  const kb = new InlineKeyboard();
  addShareButton(
    kb,
    { link: token.link, title: token.title, poetLabel: token.poetLabel, excerpt: lines.join(" / ") },
    ctx.me?.username,
    `falimg:${ghazalNumber}`
  );
  kb.text(primaryLabel("خواندن کامل شعر"), `full:${fullTokenId}`).row();

  const cacheKey = cardCacheKey({
    type: "fal",
    link: token.link,
    theme,
    version: CARD_LAYOUT_VERSION,
  });
  const cachedFileId = await getCachedCardFileId(cacheKey);
  if (cachedFileId) {
    try {
      await ctx.replyWithPhoto(cachedFileId, {
        caption: caption.slice(0, 1024),
        reply_markup: kb,
      });
      return;
    } catch {
      // Stale file_id: fall through and re-render.
    }
  }
  const png = renderCardPng({
    lines,
    ghazalNumber,
    interpretation,
    theme,
    botUsername: ctx.me?.username,
  });
  const sent = await ctx.replyWithPhoto(new InputFile(png, "fal-card.png"), {
    caption: caption.slice(0, 1024),
    reply_markup: kb,
  });
  const photos = sent.photo ?? [];
  const largest = photos[photos.length - 1];
  if (largest?.file_id) {
    await saveCachedCardFileId(cacheKey, largest.file_id);
  }
}

/* ------------------------------------------------------------------ */
/* علاقه‌مندی‌های من                                                    */
/* ------------------------------------------------------------------ */

const FAVORITES_PER_PAGE = 10;

function favoriteLabel(item: FavoriteItem): string {
  const icon = item.type === "fal" ? "🔮" : item.type === "beyt" ? "🎲" : "📜";
  const title =
    item.type === "beyt" && item.snippet
      ? item.snippet.split(" / ")[0]
      : item.title || item.snippet?.split(" / ")[0] || "شعر";
  const label = `${icon} ${title} — ${fullPoetName(item.poetLabel)}`;
  const chars = Array.from(label);
  return chars.length > 52 ? `${chars.slice(0, 51).join("")}…` : label;
}

async function showFavorites(ctx: Context, page: number): Promise<void> {
  const userId = ctx.from?.id;
  if (!userId) return;
  const { items, total, totalPages } = await listFavorites(
    userId,
    page,
    FAVORITES_PER_PAGE
  );
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const kb = new InlineKeyboard();
  if (items.length === 0) {
    kb.text(successLabel("🎲 بیت تصادفی"), "random_beyt_fa").row();
  }
  for (const item of items) {
    kb.text(primaryLabel(favoriteLabel(item)), `favopen:${item.id}`).row();
  }
  if (totalPages > 1) {
    if (safePage > 0) {
      kb.text(primaryLabel("◀ قبلی"), `favs:${safePage - 1}`);
    }
    if (safePage < totalPages - 1) {
      kb.text(primaryLabel("بعدی ▶"), `favs:${safePage + 1}`);
    }
    kb.row();
  }
  kb.text(dangerLabel("بازگشت"), MAIN_MENU_BACK_CALLBACK);

  const text =
    items.length === 0
      ? "❤️ <b>علاقه‌مندی‌های من</b>\n\nهنوز چیزی ذخیره نکرده‌اید. زیر هر شعر، بیت یا فال دکمهٔ 🤍 را بزنید تا اینجا بیاید."
      : `❤️ <b>علاقه‌مندی‌های من</b> (${faNumber(total)} مورد` +
        (totalPages > 1
          ? ` — بخش ${faNumber(safePage + 1)} از ${faNumber(totalPages)}`
          : "") +
        ")\n\nبرای خواندن، روی هر مورد بزنید:";
  await editMessageOrReply(ctx, text, { parse_mode: "HTML", reply_markup: kb });
}

async function openFavorite(ctx: Context, id: string): Promise<void> {
  const userId = ctx.from?.id;
  if (!userId) return;
  const item = await getFavorite(userId, id);
  if (!item) {
    await ctx.answerCallbackQuery({ text: "این مورد پیدا نشد. 🌿" });
    return;
  }
  await ctx.answerCallbackQuery();
  saveAnalyticsEvent(ctx, "favorite_open", { type: item.type, link: item.link });

  if (item.type === "beyt") {
    const rows = pairVerses(
      verseLines(await loadPoemBodyByGanjoorLink(item.link))
    );
    const couplet = rows[item.beytIndex ?? 0] ?? rows[0];
    if (!couplet) throw new Error("favorite beyt: empty poem");
    const fullTokenId = await createPoemPageToken({
      link: item.link,
      title: item.title,
      poetLabel: item.poetLabel,
    });
    const kb = new InlineKeyboard()
      .text(primaryLabel("خواندن کامل شعر"), `full:${fullTokenId}`)
      .row()
      .url(primaryLabel("مطالعه در وبسایت گنجور"), `https://ganjoor.net${item.link}`)
      .row();
    addShareButton(
      kb,
      { ...item, excerpt: couplet.filter(Boolean).join(" / ") },
      ctx.me?.username,
      `beyt:${item.link}:${item.beytIndex ?? 0}`
    );
    const prepared = await prepareFavoriteCardRow({
      actorUserId: userId,
      type: "beyt",
      poem: { ...item, excerpt: couplet.filter(Boolean).join(" / ") },
      beytIndex: item.beytIndex,
    });
    if (prepared) addFavoriteCardRow(kb, prepared.tokenId, prepared.favorited);
    kb.text(dangerLabel("🗑 حذف از علاقه‌مندی‌ها"), `favdel:${item.id}`).row();
    kb.text(dangerLabel("بازگشت به علاقه‌مندی‌ها"), "favs:0");

    const html = buildRandomVerseRichHtml({
      couplet,
      poetLabel: item.poetLabel,
      heading: "بیت محبوب ❤️",
    });
    try {
      await editOrSendRich(ctx, html, kb);
    } catch {
      const plain =
        `<b>بیت محبوب ❤️</b>\n\n${escapeHtml(couplet[0])}` +
        (couplet[1] ? `\n${escapeHtml(couplet[1])}` : "") +
        `\n\nشاعر: «${escapeHtml(fullPoetName(item.poetLabel))}»`;
      await editMessageOrReply(ctx, plain, { parse_mode: "HTML", reply_markup: kb });
    }
    return;
  }

  const poemText = await loadPoemBodyByGanjoorLink(item.link);
  const delivery = buildPoemDelivery({
    poetLabel: item.poetLabel,
    title: item.title,
    link: item.link,
    poemText,
    ...(item.type === "fal" ? { heading: "فال حافظ", blockquote: true } : {}),
  });
  const keyboard = await buildPoemActionKeyboard(
    ctx,
    { link: item.link, title: item.title, poetLabel: item.poetLabel, excerpt: item.snippet },
    "favs:0",
    { falActions: item.type === "fal", favoriteType: item.type }
  );
  await replyPoem(ctx, delivery, keyboard);
}

function addPoemActionHandlers(): void {
  const bot = PersianPoemsTelegramBot.bot;
  if (!bot) return;

  bot.callbackQuery(/^fav:([a-f\d]{24})$/i, async (ctx: Context) => {
    const id = ctx.match?.[1];
    if (id) await handleFavoriteToggle(ctx, id);
  });

  bot.callbackQuery(/^card:([a-f\d]{24})$/i, async (ctx: Context) => {
    const id = ctx.match?.[1];
    if (id) await handleCardButton(ctx, id);
  });

  // Legacy theme-picker buttons on old messages: any theme now renders
  // the one kept theme (paper) instead of erroring.
  bot.callbackQuery(
    /^cardtheme:([a-f\d]{24}):(paper|teal|minimal)$/i,
    async (ctx: Context) => {
      const id = ctx.match?.[1];
      if (id) await handleCardRender(ctx, id);
    }
  );

  bot.callbackQuery(/^favs:(\d+)$/, async (ctx: Context) => {
    await ctx.answerCallbackQuery();
    saveAnalyticsEvent(ctx, "favorites_list");
    await showFavorites(ctx, Number(ctx.match?.[1] ?? 0));
  });

  bot.callbackQuery(/^favopen:([a-f\d]{24})$/i, async (ctx: Context) => {
    const id = ctx.match?.[1];
    if (id) await openFavorite(ctx, id);
  });

  bot.callbackQuery(/^favdel:([a-f\d]{24})$/i, async (ctx: Context) => {
    const userId = ctx.from?.id;
    const id = ctx.match?.[1];
    if (!userId || !id) return;
    const removed = await removeFavorite(userId, id);
    saveAnalyticsEvent(ctx, "favorite_removed", { via: "list" });
    await ctx.answerCallbackQuery({
      text: removed ? "از علاقه‌مندی‌ها حذف شد." : "این مورد پیدا نشد. 🌿",
    });
    await showFavorites(ctx, 0);
  });
}

export { addPoemActionHandlers, showFavorites };
