import type { Bot } from "grammy";
import type { BotCommand } from "grammy/types";
import { adminTelegramIds } from "./admin";
import { scrubError } from "./scrub-secrets";

/** Public command menu (replaces whatever BotFather holds; re-applied on every start). */
const PUBLIC_COMMANDS: BotCommand[] = [
  { command: "start", description: "منوی اصلی" },
  { command: "fal", description: "فال حافظ" },
  { command: "beyt", description: "یک بیت تصادفی از چند شاعر" },
  { command: "random_poem", description: "یک بیت تصادفی از چند شاعر" },
  { command: "poem", description: "یک غزل تصادفی از حافظ" },
  { command: "daily_poem", description: "شعر روزانه: روشن/خاموش و انتخاب شاعر" },
  { command: "daily_fal", description: "فال روزانهٔ حافظ: روشن/خاموش" },
  { command: "mood", description: "شعر بر اساس حال‌وهوا" },
  { command: "quiz", description: "بازی حدس شاعر" },
  { command: "favorites", description: "علاقه‌مندی‌های من" },
  { command: "contact", description: "تماس با مدیر" },
  { command: "help", description: "راهنمای دستورها و امکانات" },
];

const GROUP_COMMANDS: BotCommand[] = [
  { command: "help", description: "راهنمای امکانات ربات در گروه" },
  { command: "fal", description: "فال حافظ با تفسیر و کارت تصویری" },
  { command: "beyt", description: "یک بیت تصادفی از ده شاعر" },
  { command: "mood", description: "شعر بر اساس حال‌وهوا" },
  { command: "quiz", description: "بازی حدس شاعر گروهی" },
  { command: "daily_on", description: "شعر صبحگاهی گروه: روشن (مدیر گروه)" },
  { command: "daily_off", description: "شعر صبحگاهی گروه: خاموش (مدیر گروه)" },
];

const ADMIN_ONLY_COMMANDS: BotCommand[] = [
  { command: "admin", description: "پنل مدیریت و آمار (ادمین)" },
  { command: "digest_now", description: "اجرای فوری ارسال روزانه (ادمین)" },
  { command: "stats", description: "آمار کاربران و شعرها (ادمین)" },
];

/** Best-effort: a failure here must not stop the bot. */
async function registerBotCommands(bot: Bot): Promise<void> {
  try {
    await bot.api.setMyCommands(PUBLIC_COMMANDS);
    await bot.api
      .setMyCommands(GROUP_COMMANDS, { scope: { type: "all_group_chats" } })
      .catch((e) => console.warn("bot commands: group scope failed", scrubError(e)));
    for (const chatId of adminTelegramIds()) {
      try {
        await bot.api.setMyCommands([...PUBLIC_COMMANDS, ...ADMIN_ONLY_COMMANDS], {
          scope: { type: "chat", chat_id: chatId },
        });
      } catch (e) {
        // e.g. admin has not started the bot yet (400 chat not found);
        // public commands above already registered.
        console.warn(
          `bot commands: admin scope failed for chat ${chatId}:`,
          scrubError(e)
        );
      }
    }
    console.log(
      `bot commands registered: ${PUBLIC_COMMANDS.length} public, admin scope for ${adminTelegramIds().size} chat(s)`
    );
  } catch (e) {
    console.error("bot commands: setMyCommands failed", scrubError(e));
  }
}

export { GROUP_COMMANDS, PUBLIC_COMMANDS, registerBotCommands };
