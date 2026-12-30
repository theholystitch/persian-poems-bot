import * as cheerio from "cheerio";
import { Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../../../services/analytics";
import {
  extractPoemsText,
  fetchHtmlPageFromGanjoor,
  getPoems,
  loadHtml,
} from "../../../services/ganjoor-crawler";
import PersianPoemsTelegramBot from "../../../services/telegram-bot";
import { dangerLabel, primaryLabel, successLabel } from "../../../shared/button-style";
import { createPoetListFa } from "../../../shared/commands";
import { editMessageOrReply, poemAwareMenuMode } from "../../../shared/menu-delivery";
import {
  buildPoemActionKeyboard,
  type PoemListNav,
} from "../../../shared/poem-display";
import { ganjoorIndexPathFromPoemLink } from "../../../shared/ganjoor-path";
import { showPoemListPage, showPoetBio } from "../../../shared/poem-list";
import { derivePoemTitle } from "../../../shared/poem-titles";
import { buildPoemDelivery, replyPoem } from "../../../shared/send-poem-message";
import {
  falInterpretationForNumber,
  parseFalTafsirCallback,
} from "../../../shared/fal-interpretation";
import { loadPoemBodyByGanjoorLink } from "../../../shared/load-ganjoor-poem";
import {
  falKeyForContext,
  pickAndRecordFal,
} from "../../../services/fal-history";
import { faNumber } from "../../../shared/rich-message";
const config = {
  pagination: {
    itemPerPage: 10,
  },
  wikiPediaUrl: "https://fa.wikipedia.org/wiki/%D8%AD%D8%A7%D9%81%D8%B8",
  sourceBaseUrl: "https://ganjoor.net/",
};

const showHafezBio = async (ctx: Context) => {
  const text =
    "خواجه شمس‌الدین محمد شیرازی متخلص به «حافظ»، غزلسرای بزرگ و از خداوندان شعر و ادب پارسی است. وی حدود سال ۷۲۶ هجری قمری در شیراز متولد شد. علوم و فنون را در محفل درس استادان زمان فراگرفت و در علوم ادبی عصر پایه‌ای رفیع یافت. خاصه در علوم فقهی و الهی تأمل بسیار کرد و قرآن را با چهارده روایت مختلف از بر داشت. گوته دانشمند بزرگ و شاعر و سخنور مشهور آلمانی دیوان شرقی خود را به نام او و با کسب الهام از افکار وی تدوین کرد. دیوان اشعار او شامل غزلیات، چند قصیده، چند مثنوی، قطعات و رباعیات است. وی به سال ۷۹۲ هجری قمری در شیراز درگذشت. آرامگاه او در حافظیهٔ شیراز زیارتگاه صاحبنظران و عاشقان شعر و ادب پارسی است.    ";
  const keyboard = new InlineKeyboard();
  keyboard
    .url(primaryLabel("سایت ویکیپدیا"), config.wikiPediaUrl)
    .row()
    .text(dangerLabel("بازگشت"), "back:fa")
    .row();

  return showPoetBio(ctx, {
    poetLabel: "حافظ",
    bioText: text,
    wikiUrl: config.wikiPediaUrl,
    keyboard,
  });
};

const showPoem = async (
  ctx: Context,
  text: string,
  link: string,
  title?: string,
  listNav?: PoemListNav | null,
  opts?: {
    blockquote?: boolean;
    heading?: string;
    falActions?: boolean;
    interpretation?: string;
    /** Render this page (tafsir append jumps to the last page). */
    page?: number;
  }
) => {
  const plain = text.replace(/<[^>]+>/g, " ");
  const resolvedTitle = title ?? derivePoemTitle(plain);
  const keyboard = await buildPoemActionKeyboard(
    ctx,
    { link, title: resolvedTitle, poetLabel: "حافظ" },
    "hafez_poems:fa",
    {
      ...(listNav ? { listNav } : {}),
      falActions: opts?.falActions,
      falInterpretationShown: Boolean(opts?.interpretation),
    }
  );
  const delivery = buildPoemDelivery({
    poetLabel: "حافظ",
    title: resolvedTitle,
    link,
    poemText: text,
    heading: opts?.heading,
    blockquote: opts?.blockquote,
    interpretation: opts?.interpretation,
  });
  await replyPoem(ctx, delivery, keyboard, {
    page: opts?.page ?? (opts?.interpretation ? delivery.totalPages - 1 : undefined),
  });
};

const showPage = (
  list: any,
  ctx: Context,
  pageNum: number,
  editOrReplyToMessage: "replyMessage" | "editMessage",
  type: string
) => {
  const perPage = config.pagination.itemPerPage;
  return showPoemListPage(ctx, {
    header: "اشعار حافظ",
    items: list,
    pageNum,
    itemPerPage: perPage,
    mode: editOrReplyToMessage,
    itemCallback: (item) => `hafez_poems_select_fa:${item.link}`,
    prevCallback: pageNum > 0 ? `hafez_page:${pageNum - 1}:${type}` : undefined,
    prevLabel: "⬅️ Previous",
    nextCallback:
      (pageNum + 1) * perPage < list.length
        ? `hafez_page:${pageNum + 1}:${type}`
        : undefined,
    nextLabel: "Next ➡️",
    backCallback: "hafez_poems:fa",
  }).catch((e) => console.error("hafez list page failed", e));
};

const createHafezMenuFa = (
  ctx: Context,
  editOrReply: "editMessage" | "replyMessage"
) => {
  const menu = new InlineKeyboard();

  const text =
    "به ربات تلگرام شعر های حافظ خوش آمدید. در این ربات، شما می توانید شعر های زیبای حافظ را بخوانید. همچنین با استفاده از دستور /poem می توانید شعر روز را دریافت کنید. لذت ببرید.";

  menu.text(primaryLabel("اشعار حافظ"), "hafez_poems:fa").row();
  menu.text(successLabel("فال حافظ"), "hafez_get_fal").row();
  menu.text(primaryLabel("درباره حافظ"), "hafez_bio:fa").row();
  menu.text(primaryLabel("📊 آمار حافظ"), "poet_stats:hafez").row();
  menu.text(dangerLabel("بازگشت"), "menu_poets").row();

  if (editOrReply === "editMessage") {
    return editMessageOrReply(ctx, text, {
      reply_markup: menu,
    });
  }
  if (editOrReply === "replyMessage") {
    return ctx.reply(text, {
      reply_markup: menu,
    });
  }
};

const createHafez = (
  ctx: Context,
  editOrReply: "editMessage" | "replyMessage" = "editMessage"
) => {
  const newMenu = new InlineKeyboard()
    .text(primaryLabel("غزلیات"), "hafez_ghazal")
    .row()
    .text(primaryLabel("رباعیات"), "hafez_robaee2")
    .row()
    .text(primaryLabel("قطعات"), "hafez_ghete")
    .row()
    .text(primaryLabel("قصاید"), "hafez_ghaside")
    .row()
    .text(primaryLabel("مثنوی"), "hafez_masnavi")
    .row()
    .text(primaryLabel("ساقی نامه"), "hafez_saghiname")
    .row()

    .text(dangerLabel("بازگشت"), "go-back-to-hafez-list");

  if (editOrReply === "editMessage") {
    return editMessageOrReply(ctx, "لطفا یک مورد را انتخاب نمایید", {
      reply_markup: newMenu,
    });
  }
  if (editOrReply === "replyMessage") {
    return ctx.reply("لطفا یک مورد انتخاب کنید", {
      reply_markup: newMenu,
    });
  }
};

const selectAndRenderRandomGhazal = async (ctx: Context) => {
  // Direct sh1..sh495 pick (the ghazal index page groups links into
  // excerpt blocks, so list-based picking only ever reached a few dozen
  // ghazals), non-repeating per person/chat via fal_history (// «فال نباید برای یک شخص تکرار شود») — resets after all 495, never repeating
  // the last one across the reset.
  const falKey = falKeyForContext(ctx);
  const n = falKey
    ? await pickAndRecordFal(falKey, "bot")
    : 1 + Math.floor(Math.random() * 495);
  saveAnalyticsEvent(ctx, "fal_view", { ghazal: n });
  const link = `/hafez/ghazal/sh${n}`;
  const poemText = await loadPoemBodyByGanjoorLink(link);
  await showPoem(ctx, poemText, link, `غزل شمارهٔ ${faNumber(n)}`, null, {
    blockquote: true,
    heading: "فال حافظ",
    falActions: true,
  });
};

/** «🔮 تفسیر فال»: append interpretation under the ghazal in the SAME message. */
const showFalInterpretation = async (ctx: Context, ghazalNumber: number) => {
  const interpretation = falInterpretationForNumber(ghazalNumber);
  if (!interpretation) {
    await ctx.answerCallbackQuery({ text: "تفسیر این غزل پیدا نشد. 🌿" });
    return;
  }
  await ctx.answerCallbackQuery();
  saveAnalyticsEvent(ctx, "fal_interpretation_view", { ghazal: ghazalNumber });
  const link = `/hafez/ghazal/sh${ghazalNumber}`;
  const poemText = await loadPoemBodyByGanjoorLink(link);
  await showPoem(
    ctx,
    poemText,
    link,
    `غزل شمارهٔ ${faNumber(ghazalNumber)}`,
    null,
    {
      blockquote: true,
      heading: "فال حافظ",
      falActions: true,
      interpretation,
    }
  );
};

const addHafezFaCallbacks = () => {
  // callbacks
  PersianPoemsTelegramBot.bot?.callbackQuery(/hafez_page:(.+)/, async (ctx: Context) => {
    const pageNum = parseInt(String(ctx.match![1]));
    saveAnalyticsEvent(ctx, `hafez_page:${pageNum}`);

    const type = ctx.callbackQuery!.data!.split(":")[2];
    const htmlPage = await fetchHtmlPageFromGanjoor("hafez", "ghazal");
    const list = await getPoems(htmlPage);

    showPage(list, ctx, pageNum, "editMessage", type);
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /hafez_poems_select_fa:(.+)/,
    async (ctx: Context) => {
      const itemLink = String(ctx.match![1]);
      const type = itemLink.split("/hafez/")[1];
      saveAnalyticsEvent(ctx, `hafez_poems_select_fa:${type}`);

      const htmlPage = await fetchHtmlPageFromGanjoor("hafez", type);
      const poemText = await extractPoemsText(htmlPage);

      const indexPath = ganjoorIndexPathFromPoemLink("hafez", itemLink);
      let listNav: PoemListNav | undefined;
      let poemTitle: string | undefined;
      if (indexPath) {
        const listPage = await fetchHtmlPageFromGanjoor("hafez", indexPath);
        const list = await getPoems(listPage);
        const listIndex = list.findIndex((x: { link: string }) => x.link === itemLink);
        if (listIndex !== -1 && list.length > 1) {
          poemTitle = list[listIndex]?.text;
          listNav = {
            author: "hafez",
            indexPath,
            listIndex,
            listLength: list.length,
            backCallback: "hafez_poems:fa",
            poetLabel: "حافظ",
          };
        }
      }

      await showPoem(ctx, poemText, itemLink, poemTitle, listNav);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(/hafez_ghazal/, async (ctx: any) => {
    const htmlPage = await fetchHtmlPageFromGanjoor("hafez", "ghazal");
    const list = await getPoems(htmlPage);
    saveAnalyticsEvent(ctx, "ghazal");
    showPage(list, ctx, 0, "editMessage", "ghazal");
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/hafez_ghete/, async (ctx: any) => {
    const htmlPage = await fetchHtmlPageFromGanjoor("hafez", "ghete");
    const list = await getPoems(htmlPage);
    saveAnalyticsEvent(ctx, "ghete");

    showPage(list, ctx, 0, "editMessage", "ghete");
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/hafez_robaee2/, async (ctx: any) => {
    const htmlPage = await fetchHtmlPageFromGanjoor("hafez", "robaee2");
    const list = await getPoems(htmlPage);
    saveAnalyticsEvent(ctx, "hafez_robaee2");

    showPage(list, ctx, 0, "editMessage", "robaee2");
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/hafez_ghaside/, async (ctx: any) => {
    const htmlPage = await fetchHtmlPageFromGanjoor("hafez", "ghaside");
    const list = await getPoems(htmlPage);
    saveAnalyticsEvent(ctx, "hafez_ghaside");

    showPage(list, ctx, 0, "editMessage", "ghaside");
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/hafez_masnavi/, async (ctx: any) => {
    saveAnalyticsEvent(ctx, "hafez_masnavi");
    const htmlPage = await fetchHtmlPageFromGanjoor("hafez", "masnavi");
    const poem = await extractPoemsText(htmlPage);
    await showPoem(ctx, poem, "hafez/masnavi", "مثنوی");
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/hafez_saghiname/, async (ctx: any) => {
    const htmlPage = await fetchHtmlPageFromGanjoor("hafez", "saghiname");
    const poem = await extractPoemsText(htmlPage);
    saveAnalyticsEvent(ctx, "saghiname");

    await showPoem(ctx, poem, "hafez/saghiname", "ساقی نامه");
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/hafez_bio:fa/, async (ctx: any) => {
    saveAnalyticsEvent(ctx, "hafez_bio");
    await showHafezBio(ctx);
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /^fal_tafsir:\d{1,3}$/,
    async (ctx: any) => {
      const n = parseFalTafsirCallback(ctx.callbackQuery?.data ?? "");
      if (n != null) await showFalInterpretation(ctx, n);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(/hafez_get_fal/, async (ctx: any) => {
    saveAnalyticsEvent(ctx, "hafez_get_fal");

    selectAndRenderRandomGhazal(ctx);
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/hafez_poems:fa/, async (ctx: any) => {
    await ctx.answerCallbackQuery();
    saveAnalyticsEvent(ctx, "hafez_poems:fa");

    return createHafez(ctx, poemAwareMenuMode(ctx));
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/back:fa/, async (ctx: any) => {
    saveAnalyticsEvent(ctx, "back:fa");

    return createHafezMenuFa(ctx, "editMessage");
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /hafez_main_menu_back_fa/,
    async (ctx: any) => {
      saveAnalyticsEvent(ctx, "hafez_main_menu_back_fa");

      console.log(ctx);
      return createPoetListFa(ctx);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /go-back-to-hafez-list/,
    async (ctx: any) => {
      saveAnalyticsEvent(ctx, "go-back-to-hafez-list");

      console.log(ctx);
      return createHafezMenuFa(ctx, "editMessage");
    }
  );
};

export {
  showPoem,
  showPage,
  createHafezMenuFa,
  createHafez,
  selectAndRenderRandomGhazal,
  addHafezFaCallbacks,
  config,
};
