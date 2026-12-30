import { Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../services/analytics";
import {
  extractPoemsText,
  fetchHtmlPageFromGanjoor,
  getPoems,
} from "../services/ganjoor-crawler";
import { PoemNavToken } from "../services/poem-nav-tokens";
import PersianPoemsTelegramBot from "../services/telegram-bot";
import { pathAfterAuthor } from "./ganjoor-path";
import { buildPoemActionKeyboard, type PoemListNav } from "./poem-display";
import { POET_POOL } from "./poet-pool";
import { buildPoemDelivery, replyPoem } from "./send-poem-message";
import { loadPoemBodyByGanjoorLink } from "./load-ganjoor-poem";
import { MAIN_MENU_BACK_CALLBACK } from "./main-menu-keyboard";

function useChunkSplitForAuthor(author: string): boolean {
  const e = POET_POOL.find((p) => p.author === author);
  return e?.useChunkSplit ?? false;
}

type NavBase = {
  author: string;
  indexPath: string;
  backCallback: string;
  poetLabel: string;
};

async function renderPoemAtListIndex(
  ctx: Context,
  nav: NavBase,
  listIndex: number
): Promise<void> {
  const htmlPage = await fetchHtmlPageFromGanjoor(nav.author, nav.indexPath);
  const list = await getPoems(htmlPage);
  if (listIndex < 0 || listIndex >= list.length) return;

  const item = list[listIndex];
  if (!item?.link) return;

  const rel = pathAfterAuthor(nav.author, item.link);
  const poemHtml = await fetchHtmlPageFromGanjoor(nav.author, rel);
  const poemText = await extractPoemsText(poemHtml);

  const delivery = buildPoemDelivery({
    poetLabel: nav.poetLabel,
    title: item.text,
    link: item.link,
    poemText,
    useChunkSplit: useChunkSplitForAuthor(nav.author),
  });

  const listNav: PoemListNav = {
    author: nav.author,
    indexPath: nav.indexPath,
    listIndex,
    listLength: list.length,
    backCallback: nav.backCallback,
    poetLabel: nav.poetLabel,
  };

  const keyboard = await buildPoemActionKeyboard(
    ctx,
    {
      link: item.link,
      title: item.text,
      poetLabel: nav.poetLabel,
    },
    nav.backCallback,
    { listNav }
  );

  await replyPoem(ctx, delivery, keyboard);
}

function addPoemNavCallbacks(): void {
  PersianPoemsTelegramBot.bot?.callbackQuery(
    /^pnv:([a-f\d]{24}):([np])$/i,
    async (ctx: Context) => {
      const id = ctx.match?.[1];
      const dir = ctx.match?.[2];
      if (!id || !dir) return;

      const token = await PoemNavToken.findById(id).lean();
      if (!token) {
        await ctx.answerCallbackQuery({
          text: "این دکمه منقضی شده؛ دوباره از فهرست باز کنید.",
        });
        return;
      }

      await ctx.answerCallbackQuery();
      saveAnalyticsEvent(ctx, `pnv:${dir}`);

      const delta = dir === "n" ? 1 : -1;
      const nextIdx = token.listIndex + delta;

      const htmlPage = await fetchHtmlPageFromGanjoor(
        token.author,
        token.indexPath
      );
      const list = await getPoems(htmlPage);
      if (nextIdx < 0 || nextIdx >= list.length) return;

      await renderPoemAtListIndex(
        ctx,
        {
          author: token.author,
          indexPath: token.indexPath,
          backCallback: token.backCallback,
          poetLabel: token.poetLabel,
        },
        nextIdx
      );
    }
  );
}


/** «ادامهٔ شعر» / «بخش قبلی»: re-fetch the poem, render the requested page. */
function addPoemPageCallbacks(): void {
  PersianPoemsTelegramBot.bot?.callbackQuery(
    /^pg:([a-f\d]{24}):(\d+)$/i,
    async (ctx: Context) => {
      const id = ctx.match?.[1];
      const page = Number(ctx.match?.[2]);
      if (!id || !Number.isFinite(page)) return;
      const token = await PoemNavToken.findById(id).lean();
      if (!token?.link) {
        await ctx.answerCallbackQuery({
          text: "این دکمه منقضی شده؛ شعر را دوباره باز کنید.",
        });
        return;
      }
      await ctx.answerCallbackQuery();
      saveAnalyticsEvent(ctx, "poem_page", {
        poet: token.link.replace(/^\//, "").split("/")[0] ?? "",
        page,
        link: token.link,
      });
      const poemText = await loadPoemBodyByGanjoorLink(token.link);
      const delivery = buildPoemDelivery({
        poetLabel: token.poetLabel ?? "",
        title: token.title ?? "",
        link: token.link,
        poemText,
        heading: token.heading || undefined,
        page,
      });
      const base = new InlineKeyboard();
      if (Array.isArray(token.keyboard)) {
        base.inline_keyboard.push(...(token.keyboard as InlineKeyboard["inline_keyboard"]));
      }
      await replyPoem(ctx, delivery, base, {
        page,
        pageTokenId: id,
        skipAnalytics: true,
      });
    }
  );

  /** «خواندن کامل شعر» from a بیت تصادفی card. */
  PersianPoemsTelegramBot.bot?.callbackQuery(
    /^full:([a-f\d]{24})$/i,
    async (ctx: Context) => {
      const id = ctx.match?.[1];
      if (!id) return;
      const token = await PoemNavToken.findById(id).lean();
      if (!token?.link) {
        await ctx.answerCallbackQuery({
          text: "این دکمه منقضی شده؛ یک بیت دیگر بگیرید.",
        });
        return;
      }
      await ctx.answerCallbackQuery();
      const poemText = await loadPoemBodyByGanjoorLink(token.link);
      const delivery = buildPoemDelivery({
        poetLabel: token.poetLabel ?? "",
        title: token.title ?? "",
        link: token.link,
        poemText,
      });
      const keyboard = await buildPoemActionKeyboard(
        ctx,
        {
          link: token.link,
          title: token.title ?? "",
          poetLabel: token.poetLabel ?? "",
        },
        MAIN_MENU_BACK_CALLBACK,
        { verseActions: true }
      );
      await replyPoem(ctx, delivery, keyboard);
    }
  );
}

export { addPoemNavCallbacks, addPoemPageCallbacks };
