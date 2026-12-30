import { Context, InlineKeyboard, NextFunction } from "grammy";
import { alertAdmins } from "../services/admin-alerts";
import { saveAnalyticsEvent } from "../services/analytics";
import {
  getSponsorChannel,
  isMemberStatus,
  sponsorJoinUrl,
  type SponsorChannel,
} from "../services/bot-settings";
import PersianPoemsTelegramBot from "../services/telegram-bot";
import { isAdmin } from "./admin";
import { primaryLabel, successLabel } from "./button-style";
import { buildMainKeyboard } from "./main-menu-keyboard";

/**
 * Sponsor-channel forced join (2026-12-30): when a sponsor
 * channel is configured AND enabled in the admin panel, private
 * non-admin users must be a member of it to use the bot. Groups are
 * never gated; admins are exempt. Membership checks are cached ~5
 * minutes per user; the «✅ عضو شدم، بررسی کن» button forces a recheck.
 *
 * Fail-open: if getChatMember errors (e.g. the bot was removed from
 * the channel) users are let through and admins are alerted (deduped
 * by alertAdmins) instead of locking everyone out.
 */

export const SPONSOR_CHECK_CALLBACK = "sponsor_check";
const MEMBER_CACHE_MS = 5 * 60_000;
const memberCache = new Map<string, { joined: boolean; at: number }>();

type MembershipApi = {
  getChatMember: (
    chatId: number,
    userId: number
  ) => Promise<{ status: string; is_member?: boolean }>;
};

function cacheKey(channel: SponsorChannel, userId: number): string {
  return `${channel.chatId}:${userId}`;
}

/**
 * Is this user a member of the sponsor channel?
 * Returns true when the gate is off, the user is an admin, membership
 * is confirmed, or the check itself fails (fail-open + admin alert).
 */
async function isSponsorMember(
  userId: number | undefined,
  opts: { force?: boolean; api?: MembershipApi } = {}
): Promise<boolean> {
  const channel = await getSponsorChannel().catch(() => null);
  if (!channel?.enabled) return true;
  if (!userId || isAdmin(userId)) return true;

  const key = cacheKey(channel, userId);
  const cached = memberCache.get(key);
  if (!opts.force && cached && Date.now() - cached.at < MEMBER_CACHE_MS) {
    return cached.joined;
  }
  const api =
    opts.api ??
    (PersianPoemsTelegramBot.bot.api as unknown as MembershipApi);
  try {
    const member = await api.getChatMember(channel.chatId, userId);
    const joined = isMemberStatus(member.status, member.is_member);
    memberCache.set(key, { joined, at: Date.now() });
    return joined;
  } catch (e) {
    // Fail open: a broken check (bot removed from channel, channel
    // deleted…) must not lock every user out. Admins get one alert.
    console.error("sponsor membership check failed (fail-open)", e);
    void alertAdmins(
      PersianPoemsTelegramBot.bot,
      "بررسی عضویت کانال اسپانسر ناموفق بود",
      e,
      "احتمالاً ربات از کانال اسپانسر حذف شده یا ادمین نیست. تا درست‌شدنش، کاربران بدون بررسی عضویت وارد ربات می‌شوند. از پنل مدیریت ← کانال اسپانسر وضعیت را بررسی کنید."
    );
    return true;
  }
}

function sponsorGateKeyboard(channel: SponsorChannel): InlineKeyboard {
  const kb = new InlineKeyboard();
  const joinUrl = sponsorJoinUrl(channel);
  if (joinUrl) {
    kb.url(successLabel("📢 عضویت در کانال"), joinUrl).row();
  }
  kb.text(primaryLabel("✅ عضو شدم، بررسی کن"), SPONSOR_CHECK_CALLBACK);
  return kb;
}

function sponsorGateText(channel: SponsorChannel): string {
  const name = channel.title
    ? `«${channel.title}»`
    : channel.username
      ? `@${channel.username}`
      : "اسپانسر";
  return (
    `📢 برای استفاده از ربات اول عضو کانال ${name} شو.\n\n` +
    "روی دکمهٔ عضویت بزن، عضو کانال شو و بعد «✅ عضو شدم، بررسی کن» رو بزن تا ربات برات باز بشه. 🌿"
  );
}

async function sendSponsorGate(ctx: Context): Promise<void> {
  const channel = await getSponsorChannel().catch(() => null);
  if (!channel) return;
  saveAnalyticsEvent(ctx, "sponsor_gate_shown");
  const keyboard = sponsorGateKeyboard(channel);
  if (ctx.callbackQuery) {
    await ctx
      .answerCallbackQuery({
        text: "اول عضو کانال اسپانسر شو 📢",
        show_alert: true,
      })
      .catch(() => undefined);
  }
  await ctx.reply(sponsorGateText(channel), { reply_markup: keyboard });
}

/**
 * Register the gate. MUST run before the command/callback handlers in
 * src/index.ts so private updates are checked first. The recheck
 * callback is registered first so it always reaches its handler.
 */
function addSponsorGate(): void {
  const bot = PersianPoemsTelegramBot.bot;

  bot.callbackQuery(
    new RegExp(`^${SPONSOR_CHECK_CALLBACK}$`),
    async (ctx) => {
      const channel = await getSponsorChannel().catch(() => null);
      if (!channel?.enabled || (await isSponsorMember(ctx.from?.id, { force: true }))) {
        await ctx.answerCallbackQuery({ text: "عضویتت تأیید شد ✅" });
        saveAnalyticsEvent(ctx, "sponsor_gate_passed");
        await ctx.reply(
          "عضویتت تأیید شد ✅ به ربات شعر فارسی خوش آمدی. 📜\nاز منوی زیر انتخاب کن:",
          { reply_markup: buildMainKeyboard(ctx.from?.id) }
        );
        return;
      }
      await ctx.answerCallbackQuery({
        text: "هنوز عضو کانال نشدی؛ اول عضو شو بعد دوباره بررسی کن 📢",
        show_alert: true,
      });
      saveAnalyticsEvent(ctx, "sponsor_gate_recheck_failed");
    }
  );

  bot.use(async (ctx: Context, next: NextFunction) => {
    // Only private chats are gated; groups/channels keep working, and
    // inline queries are gated in the inline handler (switch_pm).
    if (ctx.chat?.type !== "private") return next();
    if (!ctx.from || isAdmin(ctx.from.id)) return next();
    const channel = await getSponsorChannel().catch(() => null);
    if (!channel?.enabled) return next();
    if (await isSponsorMember(ctx.from.id)) return next();
    await sendSponsorGate(ctx);
  });
}

export {
  addSponsorGate,
  isSponsorMember,
  sponsorGateKeyboard,
  sponsorGateText,
};
