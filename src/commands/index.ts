import { selectAndRenderRandomGhazal } from "../poets/hafez/fa";
import { saveAnalyticsEvent } from "../services/analytics";
import PersianPoemsTelegramBot from "../services/telegram-bot";
import { upsertUserOnStart } from "../services/users";
import {
  formatRunSummary,
  runDailyBroadcasts,
  type BroadcastSelection,
} from "../jobs/daily-digest";
import { isAdmin } from "../shared/admin";
import { showMainMenu } from "../shared/commands";
import { showDailyDigestSettings } from "../shared/daily-digest-settings";
import { selectAndRenderRandomVerse } from "../shared/random-verse";
import { PoemNavToken } from "../services/poem-nav-tokens";
import { loadPoemBodyByGanjoorLink } from "../shared/load-ganjoor-poem";
import { buildPoemActionKeyboard } from "../shared/poem-display";
import { MAIN_MENU_BACK_CALLBACK } from "../shared/main-menu-keyboard";
import { buildPoemDelivery, replyPoem } from "../shared/send-poem-message";
import { buildStatsReport } from "../shared/stats";
import { abandonQuizForChat, startQuiz } from "../shared/quiz";
import { showMoodMenu } from "../shared/mood";
import { showFavorites } from "../shared/poem-actions";

const BROADCAST_SELECTIONS: BroadcastSelection[] = ["morning", "digest", "fal", "yalda"];

/** Deep link `t.me/<bot>?start=daily` lands on the daily settings instead of the main menu. */
const START_DAILY_PARAM = "daily";

function commandArg(match: unknown): string {
  return typeof match === "string" ? match.trim() : "";
}

const addDefaultCommands = () => {
  PersianPoemsTelegramBot.addCommandEventListener("start", async (ctx) => {
    await upsertUserOnStart(ctx);
    const startArg = commandArg(ctx.match);
    // Deep links from shared messages: beyt / fal / t_<token> (full poem).
    if (startArg === "beyt") {
      saveAnalyticsEvent(ctx, "start_beyt_deeplink");
      await selectAndRenderRandomVerse(ctx);
      return;
    }
    if (startArg === "fal") {
      saveAnalyticsEvent(ctx, "start_fal_deeplink");
      await selectAndRenderRandomGhazal(ctx);
      return;
    }
    if (/^t_[a-f\d]{24}$/i.test(startArg)) {
      saveAnalyticsEvent(ctx, "start_poem_deeplink");
      const token = await PoemNavToken.findById(startArg.slice(2)).lean();
      if (token?.link) {
        const poemText = await loadPoemBodyByGanjoorLink(token.link);
        const delivery = buildPoemDelivery({
          poetLabel: token.poetLabel ?? "",
          title: token.title ?? "",
          link: token.link,
          poemText,
          heading: token.heading || undefined,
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
        return;
      }
      await ctx.reply("این لینک شعر منقضی شده؛ از منوی اصلی ادامه دهید. 🌿");
    }
    if (startArg === START_DAILY_PARAM) {
      saveAnalyticsEvent(ctx, "start_daily_deeplink");
      await showDailyDigestSettings(ctx);
      return;
    }
    // Plain /start ALWAYS lands on welcome + main menu — abandon any
    // active quiz round first so it can never resume over the menu
    // (2026-12-30: /start replied with quiz question 4/5).
    await abandonQuizForChat(ctx);
    saveAnalyticsEvent(ctx, "start");
    await showMainMenu(ctx);
  });

  PersianPoemsTelegramBot.addCommandEventListener("poem", async (ctx) => {
    saveAnalyticsEvent(ctx, "poem_command");
    await selectAndRenderRandomGhazal(ctx);
  });

  PersianPoemsTelegramBot.addCommandEventListener("fal", async (ctx) => {
    saveAnalyticsEvent(ctx, "fal");
    await selectAndRenderRandomGhazal(ctx);
  });

  /** «بیت تصادفی» — one random بیت from the multi-poet pool (same as the menu button). */
  PersianPoemsTelegramBot.addCommandEventListener("beyt", async (ctx) => {
    saveAnalyticsEvent(ctx, "beyt_command");
    await selectAndRenderRandomVerse(ctx);
  });

  /** Legacy alias: /random_poem now also serves a random بیت. */
  PersianPoemsTelegramBot.addCommandEventListener("random_poem", async (ctx) => {
    saveAnalyticsEvent(ctx, "random_poem_command");
    await selectAndRenderRandomVerse(ctx);
  });

  /** حال‌وهوا — mood-based بیت. */
  PersianPoemsTelegramBot.addCommandEventListener("mood", async (ctx) => {
    saveAnalyticsEvent(ctx, "mood_command");
    await showMoodMenu(ctx);
  });

  /** بازی حدس شاعر — works in private chats and groups. */
  PersianPoemsTelegramBot.addCommandEventListener("quiz", async (ctx) => {
    saveAnalyticsEvent(ctx, "quiz_command");
    await startQuiz(ctx);
  });

  /** علاقه‌مندی‌های من — saved poems/بیت‌ها/فال‌ها. */
  PersianPoemsTelegramBot.addCommandEventListener("favorites", async (ctx) => {
    saveAnalyticsEvent(ctx, "favorites_command");
    if (ctx.chat?.type === "group" || ctx.chat?.type === "supergroup") {
      // Favorites are personal: never list them in a group.
      await ctx.reply(
        "❤️ علاقه‌مندی‌ها شخصی‌اند؛ برای دیدنشون تو چت خصوصی با ربات /favorites رو بفرستید. " +
          "زیر هر شعر، بیت یا فال همین‌جا هم با دکمهٔ 🤍 می‌تونید ذخیره کنید."
      );
      return;
    }
    await showFavorites(ctx, 0);
  });

  /** Per-user daily poem / fal on-off (same screen as the main-menu button). */
  PersianPoemsTelegramBot.addCommandEventListener("daily_poem", async (ctx) => {
    saveAnalyticsEvent(ctx, "daily_poem_command");
    await showDailyDigestSettings(ctx);
  });

  PersianPoemsTelegramBot.addCommandEventListener("daily_fal", async (ctx) => {
    saveAnalyticsEvent(ctx, "daily_fal_command");
    await showDailyDigestSettings(ctx);
  });

  /** Operator only (ADMIN_TELEGRAM_IDS): `/digest_now [morning|digest|fal|yalda]` runs a broadcast right away. */
  PersianPoemsTelegramBot.addCommandEventListener("digest_now", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const arg = commandArg(ctx.match);
    const which = (BROADCAST_SELECTIONS as string[]).includes(arg)
      ? (arg as BroadcastSelection)
      : "morning";
    saveAnalyticsEvent(ctx, "digest_now_command", { which });
    await ctx.reply(`در حال اجرای ارسال (${which})…`);
    const summaries = await runDailyBroadcasts(PersianPoemsTelegramBot.bot, which);
    await ctx.reply(summaries.map(formatRunSummary).join("\n"));
  });

  /** Operator only: opt-in counts and the last week of events. */
  PersianPoemsTelegramBot.addCommandEventListener("stats", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) {
      await ctx.reply("این بخش فقط برای مدیر ربات است. 🌿");
      return;
    }
    saveAnalyticsEvent(ctx, "stats_command");
    await ctx.reply(await buildStatsReport());
  });
};

export { addDefaultCommands };
