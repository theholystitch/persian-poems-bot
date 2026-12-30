import { Context } from "grammy";
import { saveAnalyticsEvent } from "../services/analytics";
import {
  canManageGroupDaily,
  deactivateGroup,
  isGroupChatType,
  setGroupDailyEnabled,
} from "../services/group-subscriptions";
import PersianPoemsTelegramBot from "../services/telegram-bot";
import { showDailyDigestSettings } from "./daily-digest-settings";

/**
 * Group morning poem: bot added to a group -> welcome with instructions;
 * a group admin sends /daily_on (enable) or /daily_off (disable).
 * The 08:00 Tehran scheduler (jobs/daily-digest) posts to enabled groups.
 */

const GROUP_WELCOME =
  "سلام! 📜 من ربات «شعر فارسی»‌ام.\n\n" +
  "اگه مدیر گروه دستور /daily_on رو بفرسته، هر روز صبح ساعت ۸ (به وقت تهران) " +
  "یه شعر صبحگاهی از حافظ، مولانا، سعدی و بقیهٔ شاعرها همین‌جا می‌فرستم. 🌅\n\n" +
  "برای خاموش کردنش هم مدیر گروه /daily_off رو بفرسته.\n\n" +
  "دستور /help همهٔ امکانات ربات در گروه رو نشون می‌ده: فال حافظ، بیت تصادفی، حال‌وهوا و بازی حدس شاعر. 📖";

async function senderCanManage(ctx: Context): Promise<boolean> {
  const chatId = ctx.chat?.id;
  const userId = ctx.from?.id;
  if (chatId == null || userId == null) return false;
  try {
    const member = await ctx.api.getChatMember(chatId, userId);
    return canManageGroupDaily(member.status);
  } catch (e) {
    console.warn("group daily: getChatMember failed", e);
    return false;
  }
}

async function toggleGroupDaily(ctx: Context, enabled: boolean): Promise<void> {
  const chat = ctx.chat;
  if (!chat || !isGroupChatType(chat.type)) {
    // Private chat: point at the existing per-user daily settings.
    await ctx.reply(
      "این دستور برای گروه‌هاست. برای شعر روزانهٔ خودت، از تنظیمات زیر روشنش کن. 🌅"
    );
    await showDailyDigestSettings(ctx);
    return;
  }
  if (!(await senderCanManage(ctx))) {
    await ctx.reply("فقط مدیرهای گروه می‌تونن شعر صبحگاهی رو روشن یا خاموش کنن. 🌿");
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
  });
  await ctx.reply(
    enabled
      ? "شعر صبحگاهی روشن شد ✅ از فردا هر روز صبح ساعت ۸ یه شعر همین‌جا میاد. 🌅\nبرای خاموش کردن: /daily_off"
      : "شعر صبحگاهی خاموش شد. هر وقت خواستید با /daily_on دوباره روشنش کنید. 🌿"
  );
}

function addGroupDailyHandlers(): void {
  const bot = PersianPoemsTelegramBot.bot;
  if (!bot) return;

  bot.command("daily_on", async (ctx) => {
    await toggleGroupDaily(ctx, true);
  });
  bot.command("daily_off", async (ctx) => {
    await toggleGroupDaily(ctx, false);
  });

  bot.on("my_chat_member", async (ctx) => {
    const chat = ctx.chat;
    if (!chat || !isGroupChatType(chat.type)) return;
    const oldStatus = ctx.myChatMember.old_chat_member.status;
    const newStatus = ctx.myChatMember.new_chat_member.status;
    const wasIn = oldStatus === "member" || oldStatus === "administrator";
    const isIn = newStatus === "member" || newStatus === "administrator";
    if (!wasIn && isIn) {
      saveAnalyticsEvent(ctx, "group_bot_added", { chatId: chat.id });
      try {
        await ctx.api.sendMessage(chat.id, GROUP_WELCOME);
      } catch (e) {
        console.warn("group welcome failed", chat.id, e);
      }
    } else if (wasIn && !isIn) {
      // Removed/kicked/left: stop morning poems to this group.
      await deactivateGroup(chat.id, `my_chat_member:${newStatus}`);
      saveAnalyticsEvent(ctx, "group_bot_removed", { chatId: chat.id });
    }
  });
}

export { addGroupDailyHandlers, GROUP_WELCOME, senderCanManage, toggleGroupDaily };
