import { Context } from "grammy";
import { createFerdousiMenuFa } from "../../poets/ferdousi/fa";
import { createHafezMenuFa } from "../../poets/hafez/fa";
import { createKhayamMenuFa } from "../../poets/khayyam/fa";
import { createMoulaviMenuFa } from "../../poets/molana/fa";
import { createNezamiMenuFa } from "../../poets/nezami/fa";
import { createSaadiMenuFa } from "../../poets/saadi/fa";
import { createGenericPoetMenuFa } from "../../poets/generic/fa";
import { saveAnalyticsEvent } from "../../services/analytics";
import PersianPoemsTelegramBot from "../../services/telegram-bot";
import {
  buildFunKeyboard,
  buildMainKeyboard,
  buildPoetsKeyboard,
  FUN_MENU_CALLBACK,
  POETS_MENU_CALLBACK,
} from "../main-menu-keyboard";
import { selectAndRenderRandomVerse } from "../random-verse";
import { editMessageOrReply } from "../menu-delivery";
import { MOOD_MENU_CALLBACK, selectAndRenderMood, showMoodMenu } from "../mood";

/** Shared intro for /start and «منوی اصلی» (HTML). */
const MAIN_MENU_INTRO_HTML =
  "<b>به ربات شعر فارسی خوش آمدید.</b> 📜\n\n" +
  "متن شعرها از <b>گنجور</b> خوانده می‌شود. از منوی زیر انتخاب کنید:\n\n" +
  "• <b>📚 شاعران</b> — آثار حافظ، خیام، مولانا، سعدی و دیگر شاعران\n" +
  "• <b>🔮 فال حافظ</b> — نیت کنید، غزل و تفسیرش را بگیرید و با 🖼 کارت تصویری بسازید\n" +
  "• <b>🎲 بیت تصادفی</b> — یک بیت از میان ده شاعر\n" +
  "• <b>💭 حال‌وهوا</b> — حالت را بگو، بیت همان حال را بگیر\n" +
  "• <b>🌅 شعر روزانه</b> — هر روز صبح یک شعر و یک فال حافظ (پیش‌فرض خاموش است)\n" +
  "• <b>🎮 سرگرمی</b> — بازی حدس شاعر، هر دور پنج سؤال\n" +
  "• <b>❤️ علاقه‌مندی‌های من</b> — زیر هر شعر، بیت یا فال با 🤍 ذخیره کنید";

const POETS_MENU_INTRO_HTML =
  "📚 <b>شاعران</b>\n\nیک شاعر را انتخاب کنید تا آثارش را از گنجور بخوانید:";

const FUN_MENU_INTRO_HTML =
  "🎮 <b>سرگرمی</b>\n\n" +
  "• <b>بازی حدس شاعر</b> — هر دور پنج سؤال؛ در گروه هم می‌شود بازی کرد";

/** First screen after /start — new message with poet list */
const showMainMenu = (ctx: Context) => {
  return ctx.reply(MAIN_MENU_INTRO_HTML, {
    reply_markup: buildMainKeyboard(ctx.from?.id),
    parse_mode: "HTML",
  });
};

/** Return to the grouped main menu by editing current message. */
const createPoetListFa = async (ctx: Context) => {
  return editMessageOrReply(ctx, MAIN_MENU_INTRO_HTML, {
    reply_markup: buildMainKeyboard(ctx.from?.id),
    parse_mode: "HTML" as const,
  });
};

/** 📚 شاعران submenu (edit in place; fresh message if edit is refused). */
const showPoetsMenu = async (ctx: Context) => {
  return editMessageOrReply(ctx, POETS_MENU_INTRO_HTML, {
    reply_markup: buildPoetsKeyboard(),
    parse_mode: "HTML",
  });
};

/** 🎮 سرگرمی submenu (edit in place; fresh message if edit is refused). */
const showFunMenu = async (ctx: Context) => {
  return editMessageOrReply(ctx, FUN_MENU_INTRO_HTML, {
    reply_markup: buildFunKeyboard(),
    parse_mode: "HTML",
  });
};

const addSelectPoetCallbacks = () => {
  PersianPoemsTelegramBot.bot?.callbackQuery(
    new RegExp(`^${POETS_MENU_CALLBACK}$`),
    async (ctx: Context) => {
      await ctx.answerCallbackQuery();
      saveAnalyticsEvent(ctx, "menu_poets");
      await showPoetsMenu(ctx);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(
    new RegExp(`^${FUN_MENU_CALLBACK}$`),
    async (ctx: Context) => {
      await ctx.answerCallbackQuery();
      saveAnalyticsEvent(ctx, "menu_fun");
      await showFunMenu(ctx);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /select_poet_fa:(.+)/,
    async (ctx: Context) => {
      await ctx.answerCallbackQuery();
      const poetId = ctx.match?.[1];
      if (!poetId) return;

      switch (poetId) {
        case "hafez":
          return createHafezMenuFa(ctx, "editMessage");
        case "khayyam":
          return createKhayamMenuFa(ctx, "editMessage");
        case "moulavi":
          return createMoulaviMenuFa(ctx, "editMessage");
        case "saadi":
          return createSaadiMenuFa(ctx, "editMessage");
        case "ferdousi":
          return createFerdousiMenuFa(ctx, "editMessage");
        case "nezami":
          return createNezamiMenuFa(ctx, "editMessage");
        case "attar":
        case "roodaki":
        case "babataher":
        case "vahshi":
          return createGenericPoetMenuFa(ctx, poetId, "editMessage");
        default:
          return createHafezMenuFa(ctx, "editMessage");
      }
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /back_to_poet_menu_fa/,
    async (ctx: Context) => {
      await ctx.answerCallbackQuery();
      await createPoetListFa(ctx);
    }
  );

  // «بیت تصادفی» (legacy random_poem callbacks from old messages route here too).
  PersianPoemsTelegramBot.bot?.callbackQuery(
    /^(random_beyt_fa|random_poem_fa)$/,
    async (ctx: Context) => {
      saveAnalyticsEvent(ctx, "random_beyt_fa");
      await ctx.answerCallbackQuery();
      await selectAndRenderRandomVerse(ctx);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(
    new RegExp(`^${MOOD_MENU_CALLBACK}$`),
    async (ctx: Context) => {
      await ctx.answerCallbackQuery();
      saveAnalyticsEvent(ctx, "menu_mood");
      await showMoodMenu(ctx);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /^mood(?:_more)?:([a-z]+)$/,
    async (ctx: Context) => {
      await ctx.answerCallbackQuery();
      const moodId = ctx.match?.[1] ?? "";
      await selectAndRenderMood(ctx, moodId);
    }
  );

  PersianPoemsTelegramBot.bot?.callbackQuery(
    /^(random_beyt_more_fa|random_poem_more_fa)$/,
    async (ctx: Context) => {
      await ctx.answerCallbackQuery();
      saveAnalyticsEvent(ctx, "random_beyt_more_fa");
      await selectAndRenderRandomVerse(ctx);
    }
  );

};

export {
  addSelectPoetCallbacks,
  createPoetListFa,
  showFunMenu,
  showMainMenu,
  showPoetsMenu,
};
