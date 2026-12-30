import { Context, InlineKeyboard } from "grammy";
import { selectAndRenderRandomGhazal } from "../poets/hafez/fa";
import { saveAnalyticsEvent } from "../services/analytics";
import {
  getGroupDailyEnabled,
  isGroupChatType,
  setGroupDailyEnabled,
} from "../services/group-subscriptions";
import PersianPoemsTelegramBot from "../services/telegram-bot";
import { dangerLabel, primaryLabel, successLabel } from "./button-style";
import { senderCanManage } from "./group-daily";
import { MAIN_MENU_BACK_CALLBACK } from "./main-menu-keyboard";
import { editMessageOrReply } from "./menu-delivery";
import { showMoodMenu } from "./mood";
import { startQuiz } from "./quiz";
import { selectAndRenderRandomVerse } from "./random-verse";
import { buildTableRichHtml, editOrSendRich, escapeHtml } from "./rich-message";

/**
 * /help — group admins (and anyone) can see what the bot does in a group
 * without guessing commands (2026-12-30; morning poem stays
 * manual: /daily_on by a group admin, never auto-on-join).
 */

const BOT_MENTION = `@${process.env.BOT_USERNAME ?? "YourBotUsername"}`;

const GROUP_HELP_ROWS: [string, string][] = [
  ["/fal", "🔮 فال حافظ با تفسیر و کارت تصویری (غیرتکراری)"],
  ["/beyt", "🎲 بیت تصادفی از ده شاعر"],
  ["/mood", "💭 شعر بر اساس حال‌وهوا"],
  ["/quiz", "🎮 بازی حدس شاعر گروهی (هر دور پنج سؤال)"],
  ["/daily_on", "🌅 شعر صبحگاهی ساعت ۸ — روشن (فقط مدیر گروه)"],
  ["/daily_off", "🌅 شعر صبحگاهی — خاموش (فقط مدیر گروه)"],
  ["/help", "📖 همین راهنما"],
];

function groupHelpStatusLine(enabled: boolean): string {
  return enabled
    ? "🌅 شعر صبحگاهی این گروه: روشن ✅ (هر روز ساعت ۸ صبح به وقت تهران)"
    : "🌅 شعر صبحگاهی این گروه: خاموش — مدیر گروه با /daily_on روشنش می‌کند.";
}

function buildGroupHelpRichHtml(enabled: boolean): string {
  return buildTableRichHtml({
    title: "📖 راهنمای ربات شعر فارسی در گروه",
    intro:
      groupHelpStatusLine(enabled) +
      `\n\nدر هر چتی هم می‌توانید ${BOT_MENTION} را تایپ کنید` + " تا بیت تصادفی و فال حافظ را همان‌جا بفرستید. " +
      "زیر هر شعر، بیت یا فال دکمهٔ 🤍 هست؛ علاقه‌مندی‌ها شخصی‌اند و با /favorites در چت خصوصی با ربات دیده می‌شوند.",
    headers: ["دستور", "توضیح"],
    rows: GROUP_HELP_ROWS.map(([c, d]) => [c, d]),
  });
}

function buildGroupHelpPlainHtml(enabled: boolean): string {
  const lines = GROUP_HELP_ROWS.map(
    ([c, d]) => `• <b>${escapeHtml(c)}</b> — ${escapeHtml(d)}`
  ).join("\n");
  return (
    "📖 <b>راهنمای ربات شعر فارسی در گروه</b>\n\n" +
    `${escapeHtml(groupHelpStatusLine(enabled))}\n\n${lines}\n\n` +
    `در هر چتی هم می‌توانید ${BOT_MENTION} را تایپ کنید` + " تا بیت تصادفی و فال حافظ را همان‌جا بفرستید. " +
    "زیر هر شعر، بیت یا فال دکمهٔ 🤍 هست؛ علاقه‌مندی‌ها شخصی‌اند و با /favorites در چت خصوصی با ربات دیده می‌شوند."
  );
}

function buildGroupHelpKeyboard(enabled: boolean): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (enabled) {
    kb.text(dangerLabel("🌅 خاموش کردن شعر صبحگاهی"), "help_daily_off").row();
  } else {
    kb.text(successLabel("🌅 روشن کردن شعر صبحگاهی"), "help_daily_on").row();
  }
  kb.text(primaryLabel("🔮 فال حافظ"), "help_fal")
    .text(primaryLabel("🎲 بیت تصادفی"), "help_beyt")
    .row()
    .text(primaryLabel("🎮 بازی حدس شاعر"), "help_quiz")
    .text(primaryLabel("💭 حال‌وهوا"), "help_mood");
  return kb;
}

async function showGroupHelp(ctx: Context): Promise<void> {
  const chatId = ctx.chat?.id;
  const enabled = chatId != null ? await getGroupDailyEnabled(chatId) : false;
  const kb = buildGroupHelpKeyboard(enabled);
  try {
    await editOrSendRich(ctx, buildGroupHelpRichHtml(enabled), kb);
  } catch (e) {
    console.warn("rich group help failed, falling back to plain", e);
    await editMessageOrReply(ctx, buildGroupHelpPlainHtml(enabled), {
      parse_mode: "HTML",
      reply_markup: kb,
    });
  }
}

const PRIVATE_HELP_ROWS: [string, string][] = [
  ["/start", "منوی اصلی (شاعران، فال، بیت، حال‌وهوا، سرگرمی)"],
  ["/fal", "🔮 فال حافظ با تفسیر و کارت تصویری (غیرتکراری)"],
  ["/beyt", "🎲 بیت تصادفی از ده شاعر"],
  ["/mood", "💭 شعر بر اساس حال‌وهوا"],
  ["/quiz", "🎮 بازی حدس شاعر (هر دور پنج سؤال)"],
  ["/favorites", "❤️ علاقه‌مندی‌های من"],
  ["/daily_poem", "🌅 شعر و فال روزانه: روشن/خاموش"],
  ["/contact", "📨 تماس با مدیر"],
  ["/help", "📖 همین راهنما"],
];

function buildPrivateHelpRichHtml(): string {
  return buildTableRichHtml({
    title: "📖 راهنمای ربات شعر فارسی",
    intro:
      `متن شعرها از گنجور خوانده می‌شود. در هر چتی هم می‌توانید ${BOT_MENTION} را تایپ کنید` + " تا بیت تصادفی و فال حافظ را همان‌جا بفرستید. " +
      "برای شعر صبحگاهی در گروه، مدیر گروه در همان گروه /daily_on را می‌فرستد و /help راهنمای گروه را نشان می‌دهد.",
    headers: ["دستور", "توضیح"],
    rows: PRIVATE_HELP_ROWS.map(([c, d]) => [c, d]),
  });
}

function buildPrivateHelpPlainHtml(): string {
  const lines = PRIVATE_HELP_ROWS.map(
    ([c, d]) => `• <b>${escapeHtml(c)}</b> — ${escapeHtml(d)}`
  ).join("\n");
  return (
    "📖 <b>راهنمای ربات شعر فارسی</b>\n\n" +
    `${lines}\n\n` +
    `در هر چتی هم می‌توانید ${BOT_MENTION} را تایپ کنید` + " تا بیت تصادفی و فال حافظ را همان‌جا بفرستید. " +
    "برای شعر صبحگاهی در گروه، مدیر گروه در همان گروه /daily_on را می‌فرستد."
  );
}

function buildPrivateHelpKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(primaryLabel("🔮 فال حافظ"), "help_fal")
    .text(primaryLabel("🎲 بیت تصادفی"), "help_beyt")
    .row()
    .text(primaryLabel("🎮 بازی حدس شاعر"), "help_quiz")
    .text(primaryLabel("💭 حال‌وهوا"), "help_mood")
    .row()
    .text(dangerLabel("بازگشت به منوی اصلی"), MAIN_MENU_BACK_CALLBACK);
}

async function showPrivateHelp(ctx: Context): Promise<void> {
  const kb = buildPrivateHelpKeyboard();
  try {
    await editOrSendRich(ctx, buildPrivateHelpRichHtml(), kb);
  } catch (e) {
    console.warn("rich private help failed, falling back to plain", e);
    await editMessageOrReply(ctx, buildPrivateHelpPlainHtml(), {
      parse_mode: "HTML",
      reply_markup: kb,
    });
  }
}

async function toggleDailyFromHelp(ctx: Context, enabled: boolean): Promise<void> {
  const chat = ctx.chat;
  if (!chat || !isGroupChatType(chat.type)) {
    await ctx.answerCallbackQuery({ text: "این دکمه برای گروه‌هاست. 🌿" });
    return;
  }
  if (!(await senderCanManage(ctx))) {
    await ctx.answerCallbackQuery({
      text: "فقط مدیرهای گروه می‌تونن شعر صبحگاهی رو روشن یا خاموش کنن. 🌿",
      show_alert: true,
    });
    return;
  }
  await setGroupDailyEnabled({
    chatId: chat.id,
    title: "title" in chat ? chat.title : undefined,
    chatType: chat.type,
    enabled,
    addedBy: ctx.from?.id,
  });
  saveAnalyticsEvent(ctx, enabled ? "group_daily_on" : "group_daily_off", {
    chatId: chat.id,
    via: "help",
  });
  await ctx.answerCallbackQuery({
    text: enabled
      ? "شعر صبحگاهی روشن شد ✅ از فردا ساعت ۸ صبح میاد."
      : "شعر صبحگاهی خاموش شد. 🌿",
  });
  await showGroupHelp(ctx);
}

function addHelpHandlers(): void {
  const bot = PersianPoemsTelegramBot.bot;
  if (!bot) return;

  bot.command("help", async (ctx) => {
    saveAnalyticsEvent(ctx, "help_command", { chatType: ctx.chat?.type });
    if (isGroupChatType(ctx.chat?.type)) {
      await showGroupHelp(ctx);
    } else {
      await showPrivateHelp(ctx);
    }
  });

  bot.callbackQuery("help_daily_on", async (ctx) => {
    await toggleDailyFromHelp(ctx, true);
  });
  bot.callbackQuery("help_daily_off", async (ctx) => {
    await toggleDailyFromHelp(ctx, false);
  });
  bot.callbackQuery("help_fal", async (ctx) => {
    await ctx.answerCallbackQuery();
    saveAnalyticsEvent(ctx, "fal", { via: "help" });
    await selectAndRenderRandomGhazal(ctx);
  });
  bot.callbackQuery("help_beyt", async (ctx) => {
    await ctx.answerCallbackQuery();
    saveAnalyticsEvent(ctx, "beyt_command", { via: "help" });
    await selectAndRenderRandomVerse(ctx);
  });
  bot.callbackQuery("help_quiz", async (ctx) => {
    await ctx.answerCallbackQuery();
    saveAnalyticsEvent(ctx, "quiz_command", { via: "help" });
    await startQuiz(ctx);
  });
  bot.callbackQuery("help_mood", async (ctx) => {
    await ctx.answerCallbackQuery();
    saveAnalyticsEvent(ctx, "mood_command", { via: "help" });
    await showMoodMenu(ctx);
  });
}

export {
  addHelpHandlers,
  buildGroupHelpKeyboard,
  buildGroupHelpPlainHtml,
  buildGroupHelpRichHtml,
  buildPrivateHelpKeyboard,
  buildPrivateHelpRichHtml,
  GROUP_HELP_ROWS,
  groupHelpStatusLine,
  PRIVATE_HELP_ROWS,
  showGroupHelp,
  showPrivateHelp,
};
