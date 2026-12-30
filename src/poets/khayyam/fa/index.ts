import * as cheerio from "cheerio";
import { Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../../../services/analytics";
import {
  extractPoemsText,
  fetchHtmlPageFromGanjoor,
  getPoems,
} from "../../../services/ganjoor-crawler";
import PersianPoemsTelegramBot from "../../../services/telegram-bot";
import { dangerLabel, primaryLabel } from "../../../shared/button-style";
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
const config = {
  pagination: {
    itemPerPage: 10,
  },
  wikiPediaUrl: "https://fa.wikipedia.org/wiki/%D8%AE%DB%8C%D8%A7%D9%85",
  sourceBaseUrl: "https://ganjoor.net/khayyam",
};

const showBio = async (ctx: Context) => {
  const text =
    "حکیم ابوالفتح عمربن ابراهیم الخیامی مشهور به «خیام» فیلسوف و ریاضیدان و منجم و شاعر ایرانی در سال ۴۳۹ هجری قمری در نیشابور زاده شد. وی در ترتیب رصد ملکشاهی و اصلاح تقویم جلالی همکاری داشت. وی اشعاری به زبان پارسی و تازی و کتابهایی نیز به هر دو زبان دارد. از آثار او در ریاضی و جبر و مقابله رساله فی شرح ما اشکل من مصادرات کتاب اقلیدس، رساله فی الاحتیال لمعرفه مقداری الذهب و الفضه فی جسم مرکب منهما، و لوازم الامکنه را می‌توان نام برد. وی به سال ۵۲۶ هجری قمری درگذشت. رباعیات او شهرت جهانی دارد.  ";
  const keyboard = new InlineKeyboard();
  keyboard
    .url(primaryLabel("سایت ویکیپدیا"), config.wikiPediaUrl)
    .row()
    .text(dangerLabel("بازگشت"), "back_to_main_khayam:fa")
    .row();

  return showPoetBio(ctx, {
    poetLabel: "خیام",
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
  listNav?: PoemListNav | null
) => {
  const resolvedTitle = title ?? derivePoemTitle(text);
  const keyboard = await buildPoemActionKeyboard(
    ctx,
    { link, title: resolvedTitle, poetLabel: "خیام" },
    "khayam_poems:fa",
    listNav ? { listNav } : undefined
  );
  await replyPoem(
    ctx,
    buildPoemDelivery({
      poetLabel: "خیام",
      title: resolvedTitle,
      link,
      poemText: text,
    }),
    keyboard
  );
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
    header: "اشعار خیام",
    items: list,
    pageNum,
    itemPerPage: perPage,
    mode: editOrReplyToMessage,
    itemCallback: (item) => `khayam_poems_select_fa:${item.link}`,
    prevCallback: pageNum > 0 ? `khayam_page:${pageNum - 1}:${type}` : undefined,
    prevLabel: "⬅️ Previous",
    nextCallback:
      (pageNum + 1) * perPage < list.length
        ? `khayam_page:${pageNum + 1}:${type}`
        : undefined,
    nextLabel: "Next ➡️",
    backCallback: "khayam_poems:fa",
  }).catch((e) => console.error("khayyam list page failed", e));
};

const createKhayamMenuFa = (
  ctx: Context,
  editOrReply: "editMessage" | "replyMessage"
) => {
  const menu = new InlineKeyboard();

  const text =
    "به ربات تلگرام شعرهای فارسی خوش آمدید. در این ربات، شما می توانید شعر های زیبای خیام را بخوانید.";

  menu.text(primaryLabel("اشعار خیام"), "khayam_poems:fa").row();
  menu.text(primaryLabel("درباره خیام"), "khayam_bio:fa").row();
  menu.text(primaryLabel("📊 آمار خیام"), "poet_stats:khayyam").row();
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

const createKhayam = (
  ctx: Context,
  editOrReply: "editMessage" | "replyMessage" = "editMessage"
) => {
  const newMenu = new InlineKeyboard()

    .text(primaryLabel("رباعیات"), "khayam_robaee")
    .row()

    .text(dangerLabel("بازگشت"), "go-back-to-khayyam-list");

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

const addkhayamFaCallbacks = () => {
  // callbacks
  PersianPoemsTelegramBot.bot?.callbackQuery(
    /khayam_page:(.+)/,
    async (ctx: Context) => {
      const pageNum = parseInt(String(ctx.match![1]));
      saveAnalyticsEvent(ctx, `khayam_page:${pageNum}`);

      const type = ctx.callbackQuery!.data!.split(":")[2];
      const htmlPage = await fetchHtmlPageFromGanjoor("khayyam", "robaee");
      const list = await getPoems(htmlPage);

      showPage(list, ctx, pageNum, "editMessage", type);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /khayam_poems_select_fa:(.+)/,
    async (ctx: Context) => {
      const itemLink = String(ctx.match![1]);
      const type = itemLink.split("/khayyam/")[1];
      saveAnalyticsEvent(ctx, `khayam_poems_select_fa:${type}`);

      const htmlPage = await fetchHtmlPageFromGanjoor("khayyam", type);
      const poemText = await extractPoemsText(htmlPage);

      const indexPath = ganjoorIndexPathFromPoemLink("khayyam", itemLink);
      let listNav: PoemListNav | undefined;
      let poemTitle: string | undefined;
      if (indexPath) {
        const listPage = await fetchHtmlPageFromGanjoor("khayyam", indexPath);
        const list = await getPoems(listPage);
        const listIndex = list.findIndex((x: { link: string }) => x.link === itemLink);
        if (listIndex !== -1 && list.length > 1) {
          poemTitle = list[listIndex]?.text;
          listNav = {
            author: "khayyam",
            indexPath,
            listIndex,
            listLength: list.length,
            backCallback: "khayam_poems:fa",
            poetLabel: "خیام",
          };
        }
      }

      await showPoem(ctx, poemText, itemLink, poemTitle, listNav);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(/khayam_robaee/, async (ctx: any) => {
    const htmlPage = await fetchHtmlPageFromGanjoor("khayyam", "robaee");
    const list = await getPoems(htmlPage);
    saveAnalyticsEvent(ctx, "khayam_robaee");

    showPage(list, ctx, 0, "editMessage", "robaee2");
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/khayam_bio:fa/, async (ctx: any) => {
    saveAnalyticsEvent(ctx, "khayam_bio");
    await showBio(ctx);
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/khayam_poems:fa/, async (ctx: any) => {
    await ctx.answerCallbackQuery();
    saveAnalyticsEvent(ctx, "khayam_poems:fa");

    return createKhayam(ctx, poemAwareMenuMode(ctx));
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(/back:fa/, async (ctx: any) => {
    saveAnalyticsEvent(ctx, "back:fa");

    return createKhayamMenuFa(ctx, "editMessage");
  });

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /khayam_main_menu_back_fa/,
    async (ctx: any) => {
      saveAnalyticsEvent(ctx, "khayam_main_menu_back_fa");

      console.log(ctx);
      return createPoetListFa(ctx);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /go-back-to-khayyam-list/,
    async (ctx: any) => {
      saveAnalyticsEvent(ctx, "go-back-to-khayyam-list");

      console.log(ctx);
      return createKhayamMenuFa(ctx, "editMessage");
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /back_to_main_khayam/,
    async (ctx: any) => {
      saveAnalyticsEvent(ctx, "back_to_main_khayam");

      console.log(ctx);
      return createKhayamMenuFa(ctx, "editMessage");
    }
  );
};

export {
  showPoem,
  showPage,
  createKhayamMenuFa,
  createKhayam,
  addkhayamFaCallbacks,
  config,
};
