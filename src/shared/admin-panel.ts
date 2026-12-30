import { Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../services/analytics";
import {
  ContactMessage,
  contactAllowed,
  countContactLast24h,
  unreadContactCount,
  CONTACT_DAILY_LIMIT,
} from "../services/contact";
import {
  botCanCheckMembers,
  getSponsorChannel,
  parseChannelRef,
  parseInviteLink,
  saveSponsorChannel,
  sponsorJoinUrl,
  type SponsorChannel,
} from "../services/bot-settings";
import PersianPoemsTelegramBot from "../services/telegram-bot";
import { BotUser, deactivateUser } from "../services/users";
import { adminTelegramIds, isAdmin } from "./admin";
import { dangerLabel, primaryLabel, successLabel } from "./button-style";
import { MAIN_MENU_BACK_CALLBACK } from "./main-menu-keyboard";
import { editMessageOrReply } from "./menu-delivery";
import {
  buildTableRichHtml,
  editOrSendRich,
  escapeHtml,
  faNumber,
  sendRich,
} from "./rich-message";
import {
  buildAdminStatsRichHtml,
  buildStatsReport,
  collectAdminStats,
} from "./stats";

/**
 * Admin panel + «تماس با مدیر» relay.
 *
 * Panel (admin ids only): rich stats dashboard, contact inbox, and a safe
 * broadcast flow (compose -> preview -> red confirm -> rate-limited send).
 * Contact: user taps «تماس با مدیر» (or /contact), sends one message; it is
 * stored in Mongo and copied to every admin with a sender header. An admin
 * replying to that header/copy in the bot chat gets relayed back to the
 * user as «پاسخ مدیر: …».
 *
 * Pending compose states are in-memory with a 10-minute expiry (a restart
 * simply asks the user to tap the button again).
 */

const PENDING_TTL_MS = 10 * 60_000;
type Pending = {
  kind: "contact" | "broadcast" | "sponsor_channel" | "sponsor_invite";
  at: number;
};
const pending = new Map<number, Pending>();
/** Broadcast drafts awaiting confirmation, keyed by admin id. */
const broadcastDrafts = new Map<number, { text: string; at: number }>();

function setPending(userId: number, kind: Pending["kind"]): void {
  pending.set(userId, { kind, at: Date.now() });
}

function takePending(userId: number): Pending["kind"] | null {
  const p = pending.get(userId);
  if (!p) return null;
  pending.delete(userId);
  if (Date.now() - p.at > PENDING_TTL_MS) return null;
  return p.kind;
}

function senderLabel(from: {
  first_name?: string;
  last_name?: string;
  username?: string;
  id: number;
}): string {
  const name = [from.first_name, from.last_name].filter(Boolean).join(" ");
  const user = from.username ? ` (@${from.username})` : "";
  return `${name || "کاربر"}${user}`;
}

/* ------------------------------------------------------------------ */
/* Admin panel                                                         */
/* ------------------------------------------------------------------ */

function adminPanelKeyboard(unread: number): InlineKeyboard {
  return new InlineKeyboard()
    .text(primaryLabel("🔄 بروزرسانی آمار"), "admin_panel")
    .row()
    .text(primaryLabel("📢 کانال اسپانسر"), "admin_sponsor")
    .row()
    .text(
      successLabel(
        unread > 0
          ? `📨 پیام‌های تماس (${faNumber(unread)} خوانده‌نشده)`
          : "📨 پیام‌های تماس"
      ),
      "admin_contacts"
    )
    .row()
    .text(primaryLabel("📢 ارسال پیام همگانی"), "admin_broadcast")
    .row()
    .text(dangerLabel("بازگشت"), MAIN_MENU_BACK_CALLBACK);
}

async function showAdminPanel(ctx: Context): Promise<void> {
  if (!isAdmin(ctx.from?.id)) {
    await ctx.reply("این بخش فقط برای مدیر ربات است. 🌿");
    return;
  }
  const [stats, unread] = await Promise.all([
    collectAdminStats(),
    unreadContactCount(),
  ]);
  const keyboard = adminPanelKeyboard(unread);
  try {
    if (ctx.callbackQuery) {
      await editOrSendRich(ctx, buildAdminStatsRichHtml(stats, unread), keyboard);
    } else {
      await sendRich(ctx, buildAdminStatsRichHtml(stats, unread), keyboard);
    }
    return;
  } catch (e) {
    console.warn("rich admin panel failed, falling back to plain", e);
  }
  await editMessageOrReply(ctx, await buildStatsReport(), {
    reply_markup: keyboard,
  });
}

type ContactRow = {
  _id: unknown;
  firstName?: string;
  lastName?: string;
  username?: string;
  kind?: string;
  text?: string;
  read?: boolean;
  createdAt?: Date;
};

/** Pure inbox table builder (unit-tested). */
function buildContactInboxRichHtml(rows: ContactRow[]): string {
  const fmtDate = (d?: Date) =>
    d
      ? new Intl.DateTimeFormat("fa-IR", {
          timeZone: "Asia/Tehran",
          dateStyle: "short",
          timeStyle: "short",
        }).format(d)
      : "—";
  return buildTableRichHtml({
    title: "📨 پیام‌های تماس",
    intro:
      rows.length === 0
        ? "هنوز پیامی نرسیده است."
        : "برای پاسخ، روی پیام فورواردشده در همین چت ریپلای بزنید.",
    headers: ["فرستنده", "تاریخ", "متن"],
    rows: rows.map((r) => {
      const name =
        [r.firstName, r.lastName].filter(Boolean).join(" ") || "کاربر";
      const sender = `${r.read ? "" : "🆕 "}${name}${r.username ? ` (@${r.username})` : ""}`;
      const body =
        r.kind && r.kind !== "text"
          ? `[${r.kind}] ${r.text ?? ""}`.trim()
          : (r.text ?? "");
      return [sender, fmtDate(r.createdAt), body.slice(0, 120) || "—"];
    }),
  });
}

async function showContactInbox(ctx: Context): Promise<void> {
  if (!isAdmin(ctx.from?.id)) {
    await ctx.reply("این بخش فقط برای مدیر ربات است. 🌿");
    return;
  }
  const rows = (await ContactMessage.find({})
    .sort({ createdAt: -1 })
    .limit(20)
    .lean()) as ContactRow[];
  const keyboard = new InlineKeyboard()
    .text(primaryLabel("🔄 بروزرسانی"), "admin_contacts")
    .row()
    .text(dangerLabel("بازگشت به پنل"), "admin_panel");
  try {
    await editOrSendRich(ctx, buildContactInboxRichHtml(rows), keyboard);
  } catch (e) {
    console.warn("rich contact inbox failed, falling back to plain", e);
    const lines = rows.map(
      (r) =>
        `${r.read ? "" : "🆕 "}${r.firstName ?? "کاربر"}${r.username ? ` (@${r.username})` : ""}: ${(r.text ?? "").slice(0, 120)}`
    );
    await editMessageOrReply(
      ctx,
      lines.length ? lines.join("\n") : "هنوز پیامی نرسیده است.",
      { reply_markup: keyboard }
    );
  }
  // Viewing the inbox marks everything read.
  await ContactMessage.updateMany(
    { read: { $ne: true } },
    { $set: { read: true } }
  );
}

/* ------------------------------------------------------------------ */
/* Sponsor channel (forced join, configurable here)                    */
/* ------------------------------------------------------------------ */

function sponsorStatusText(channel: SponsorChannel | null): string {
  if (!channel) {
    return (
      "📢 <b>کانال اسپانسر</b>\n\n" +
      "هنوز کانالی تنظیم نشده و عضویت اجباری خاموش است.\n" +
      "با «تنظیم کانال» یک کانال عمومی (@username) یا خصوصی (آیدی عددی) انتخاب کنید؛ " +
      "کاربران برای استفاده از ربات اول باید عضو آن شوند."
    );
  }
  const joinUrl = sponsorJoinUrl(channel);
  return (
    "📢 <b>کانال اسپانسر</b>\n\n" +
    `کانال: <b>${escapeHtml(channel.title || "—")}</b>` +
    (channel.username ? ` (@${escapeHtml(channel.username)})` : " (خصوصی)") +
    `\nآیدی عددی: <code>${channel.chatId}</code>` +
    `\nلینک عضویت: ${joinUrl ? escapeHtml(joinUrl) : "— تنظیم نشده"}` +
    `\nوضعیت عضویت اجباری: <b>${channel.enabled ? "روشن ✅" : "خاموش"}</b>`
  );
}

function sponsorKeyboard(channel: SponsorChannel | null): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text(
      successLabel(channel ? "✏️ تغییر کانال" : "➕ تنظیم کانال"),
      "admin_sponsor_set"
    )
    .row();
  if (channel) {
    kb.text(primaryLabel("🔗 تنظیم لینک دعوت"), "admin_sponsor_invite").row();
    kb.text(
      channel.enabled
        ? dangerLabel("🔴 خاموش کردن عضویت اجباری")
        : successLabel("🟢 روشن کردن عضویت اجباری"),
      "admin_sponsor_toggle"
    ).row();
    kb.text(dangerLabel("🗑 حذف کانال اسپانسر"), "admin_sponsor_remove").row();
  }
  kb.text(dangerLabel("بازگشت به پنل"), "admin_panel");
  return kb;
}

async function showSponsorPanel(ctx: Context): Promise<void> {
  if (!isAdmin(ctx.from?.id)) {
    await ctx.reply("این بخش فقط برای مدیر ربات است. 🌿");
    return;
  }
  const channel = await getSponsorChannel().catch(() => null);
  await editMessageOrReply(ctx, sponsorStatusText(channel), {
    reply_markup: sponsorKeyboard(channel),
    parse_mode: "HTML",
  });
}

type ChatLike = {
  id: number;
  type: string;
  title?: string;
  username?: string;
};

/**
 * Validate a channel with getChat + the bot's own membership.
 * Returns the resolved channel fields and whether the bot is admin
 * (required to check other users' membership), or a Persian error.
 */
async function resolveSponsorChannel(
  ref: string | number
): Promise<
  | { ok: true; chat: ChatLike; botIsAdmin: boolean }
  | { ok: false; error: string }
> {
  const api = PersianPoemsTelegramBot.bot.api;
  let chat: ChatLike;
  try {
    chat = (await api.getChat(ref)) as ChatLike;
  } catch {
    return {
      ok: false,
      error:
        "کانال پیدا نشد. اگر کانال خصوصی است، اول ربات را به کانال اضافه و ادمین کنید، بعد آیدی عددی یا یک پیام فورواردشده از کانال را بفرستید.",
    };
  }
  if (chat.type !== "channel") {
    return { ok: false, error: "این یک کانال نیست؛ آیدی یا یوزرنیم کانال را بفرستید." };
  }
  let botIsAdmin = false;
  try {
    const me = await api.getMe();
    const member = await api.getChatMember(chat.id, me.id);
    botIsAdmin = botCanCheckMembers(member.status);
  } catch {
    botIsAdmin = false;
  }
  return { ok: true, chat, botIsAdmin };
}

const BOT_NOT_ADMIN_WARNING =
  "⚠️ ربات در این کانال ادمین نیست، پس نمی‌تواند عضویت کاربران را بررسی کند و عضویت اجباری روشن نمی‌شود.\n" +
  "ربات را به کانال اضافه و ادمین کنید، بعد از همین بخش «روشن کردن عضویت اجباری» را بزنید.";

async function handleSponsorChannelInput(ctx: Context): Promise<void> {
  if (!isAdmin(ctx.from?.id) || !ctx.message) return;
  const msg = ctx.message as typeof ctx.message & {
    forward_origin?: { type?: string; chat?: ChatLike };
    forward_from_chat?: ChatLike;
  };
  const forwarded =
    msg.forward_origin?.type === "channel"
      ? msg.forward_origin.chat
      : msg.forward_from_chat?.type === "channel"
        ? msg.forward_from_chat
        : undefined;
  const parsed = forwarded
    ? { kind: "id" as const, ref: forwarded.id }
    : parseChannelRef(msg.text ?? "");
  if (!parsed) {
    await ctx.reply(
      "متوجه نشدم. @username کانال، آیدی عددی آن (مثل -1001234567890) یا یک پیام فورواردشده از کانال را بفرستید.\nبرای لغو: /cancel"
    );
    return;
  }
  const resolved = await resolveSponsorChannel(parsed.ref);
  if (!resolved.ok) {
    await ctx.reply(resolved.error);
    return;
  }
  const previous = await getSponsorChannel().catch(() => null);
  const sameChannel = previous?.chatId === resolved.chat.id;
  const channel: SponsorChannel = {
    // Keep the previous on/off + invite link only for the same channel;
    // a new channel starts disabled until the admin turns it on.
    enabled: sameChannel ? (previous?.enabled ?? false) : false,
    chatId: resolved.chat.id,
    username: resolved.chat.username,
    title: resolved.chat.title ?? "",
    inviteLink: sameChannel ? previous?.inviteLink : undefined,
  };
  if (channel.enabled && !resolved.botIsAdmin) channel.enabled = false;
  await saveSponsorChannel(channel);
  saveAnalyticsEvent(ctx, "admin_sponsor_set", {
    chatId: channel.chatId,
    botIsAdmin: resolved.botIsAdmin,
  });
  await ctx.reply(
    `کانال اسپانسر تنظیم شد: «${channel.title}»` +
      (channel.username ? ` (@${channel.username})` : " (خصوصی)") +
      (resolved.botIsAdmin
        ? "\nربات در کانال ادمین است ✅"
        : `\n${BOT_NOT_ADMIN_WARNING}`) +
      (!channel.username && !channel.inviteLink
        ? "\nکانال خصوصی است؛ برای دکمهٔ عضویت، «تنظیم لینک دعوت» را بزنید و لینک دعوت کانال را بفرستید."
        : "") +
      (channel.enabled
        ? "\nعضویت اجباری روشن است."
        : "\nعضویت اجباری هنوز خاموش است؛ از دکمهٔ زیر روشنش کنید."),
    { reply_markup: sponsorKeyboard(channel) }
  );
}

async function handleSponsorInviteInput(ctx: Context): Promise<void> {
  if (!isAdmin(ctx.from?.id)) return;
  const channel = await getSponsorChannel().catch(() => null);
  if (!channel) {
    await ctx.reply("اول کانال اسپانسر را تنظیم کنید.");
    return;
  }
  const link = parseInviteLink(ctx.message?.text ?? "");
  if (!link) {
    await ctx.reply(
      "لینک معتبر نیست. لینک دعوت کانال را بفرستید، مثل https://t.me/+AbCdEfGh\nبرای لغو: /cancel"
    );
    return;
  }
  channel.inviteLink = link;
  await saveSponsorChannel(channel);
  saveAnalyticsEvent(ctx, "admin_sponsor_invite_set");
  await ctx.reply(`لینک دعوت ذخیره شد: ${link}`, {
    reply_markup: sponsorKeyboard(channel),
  });
}

async function toggleSponsor(ctx: Context): Promise<void> {
  if (!isAdmin(ctx.from?.id)) return;
  const channel = await getSponsorChannel().catch(() => null);
  if (!channel) {
    await ctx.reply("اول کانال اسپانسر را تنظیم کنید.");
    return;
  }
  if (channel.enabled) {
    channel.enabled = false;
    await saveSponsorChannel(channel);
    saveAnalyticsEvent(ctx, "admin_sponsor_disabled");
    await ctx.reply("عضویت اجباری خاموش شد؛ همه می‌توانند از ربات استفاده کنند.", {
      reply_markup: sponsorKeyboard(channel),
    });
    return;
  }
  // Turning on: re-validate so we never lock users behind a broken gate.
  const resolved = await resolveSponsorChannel(channel.chatId);
  if (!resolved.ok) {
    await ctx.reply(resolved.error);
    return;
  }
  channel.title = resolved.chat.title ?? channel.title;
  channel.username = resolved.chat.username ?? channel.username;
  if (!resolved.botIsAdmin) {
    await saveSponsorChannel(channel);
    await ctx.reply(BOT_NOT_ADMIN_WARNING, {
      reply_markup: sponsorKeyboard(channel),
    });
    return;
  }
  if (!sponsorJoinUrl(channel)) {
    await saveSponsorChannel(channel);
    await ctx.reply(
      "کانال خصوصی است و لینک دعوت ندارد؛ کاربران راهی برای عضویت ندارند. اول «تنظیم لینک دعوت» را بزنید و لینک دعوت کانال را بفرستید.",
      { reply_markup: sponsorKeyboard(channel) }
    );
    return;
  }
  channel.enabled = true;
  await saveSponsorChannel(channel);
  saveAnalyticsEvent(ctx, "admin_sponsor_enabled", { chatId: channel.chatId });
  await ctx.reply(
    `عضویت اجباری روشن شد ✅ کاربران برای استفاده از ربات اول باید عضو «${channel.title}» شوند.`,
    { reply_markup: sponsorKeyboard(channel) }
  );
}

/* ------------------------------------------------------------------ */
/* Broadcast (compose -> preview -> confirm -> rate-limited send)      */
/* ------------------------------------------------------------------ */

async function startBroadcast(ctx: Context): Promise<void> {
  if (!isAdmin(ctx.from?.id) || !ctx.from) return;
  setPending(ctx.from.id, "broadcast");
  await ctx.reply(
    "📢 متن پیام همگانی را بنویسید؛ قبل از ارسال، پیش‌نمایش و دکمهٔ تأیید نشان داده می‌شود.\nبرای لغو: /cancel"
  );
}

async function previewBroadcast(ctx: Context, text: string): Promise<void> {
  if (!ctx.from) return;
  broadcastDrafts.set(ctx.from.id, { text, at: Date.now() });
  const recipients = await BotUser.countDocuments({ active: { $ne: false } });
  const keyboard = new InlineKeyboard()
    .text(
      dangerLabel(`✅ تأیید ارسال به ${faNumber(recipients)} کاربر`),
      "admin_broadcast_confirm"
    )
    .row()
    .text(dangerLabel("لغو"), "admin_broadcast_cancel");
  await ctx.reply(
    `پیش‌نمایش پیام همگانی:\n\n${text}\n\n— به ${recipients} کاربر قابل‌دسترس ارسال می‌شود.`,
    { reply_markup: keyboard }
  );
}

async function runBroadcast(ctx: Context): Promise<void> {
  if (!isAdmin(ctx.from?.id) || !ctx.from) return;
  const draft = broadcastDrafts.get(ctx.from.id);
  broadcastDrafts.delete(ctx.from.id);
  if (!draft || Date.now() - draft.at > PENDING_TTL_MS) {
    await ctx.reply("پیش‌نویس منقضی شده؛ دوباره از پنل شروع کنید.");
    return;
  }
  const users = (await BotUser.find({ active: { $ne: false } })
    .select("telegramId")
    .lean()) as { telegramId: number }[];
  await ctx.reply(`در حال ارسال به ${users.length} کاربر…`);
  let sent = 0;
  let failed = 0;
  for (const u of users) {
    try {
      await PersianPoemsTelegramBot.bot.api.sendMessage(u.telegramId, draft.text);
      sent++;
    } catch (e) {
      failed++;
      const desc =
        e && typeof e === "object" && "description" in e
          ? String((e as { description?: unknown }).description ?? "")
          : "";
      if (/blocked|deactivated|chat not found/i.test(desc)) {
        await deactivateUser(u.telegramId, desc.slice(0, 200));
      }
    }
    // ~20 msg/s ceiling, safely under Telegram broadcast limits.
    await new Promise((r) => setTimeout(r, 50));
  }
  saveAnalyticsEvent(ctx, "admin_broadcast_sent", { sent, failed });
  await ctx.reply(`✅ ارسال تمام شد: ${sent} موفق، ${failed} ناموفق.`);
}

/* ------------------------------------------------------------------ */
/* Contact flow                                                        */
/* ------------------------------------------------------------------ */

async function startContact(ctx: Context): Promise<void> {
  if (!ctx.from) return;
  setPending(ctx.from.id, "contact");
  saveAnalyticsEvent(ctx, "contact_start");
  await ctx.reply(
    "📨 پیامت رو بنویس و بفرست؛ مستقیم به مدیر ربات می‌رسه.\nعکس و ویس هم می‌تونی بفرستی. برای لغو: /cancel",
    {
      reply_markup: new InlineKeyboard().text(
        dangerLabel("لغو"),
        "contact_cancel"
      ),
    }
  );
}

async function handleContactMessage(ctx: Context): Promise<void> {
  const from = ctx.from;
  const msg = ctx.message;
  if (!from || !msg) return;

  const sent = await countContactLast24h(from.id);
  if (!contactAllowed(sent)) {
    await ctx.reply(
      `امروز ${faNumber(CONTACT_DAILY_LIMIT)} پیام فرستادی و به سقف روزانه رسیدی؛ فردا دوباره می‌تونی پیام بدی. 🌿`
    );
    return;
  }

  const kind = msg.photo
    ? "photo"
    : msg.voice
      ? "voice"
      : msg.text
        ? "text"
        : "other";
  const text = msg.text ?? msg.caption ?? "";

  const doc = await ContactMessage.create({
    userTelegramId: from.id,
    userChatId: msg.chat.id,
    firstName: from.first_name,
    lastName: from.last_name,
    username: from.username,
    kind,
    text,
    sourceMessageId: msg.message_id,
    read: false,
    deliveries: [],
  });

  const header =
    `📨 <b>پیام تماس جدید</b>\n` +
    `از: <b>${escapeHtml(senderLabel(from))}</b>\n` +
    `برای پاسخ، روی همین پیام یا پیام بعدی ریپلای بزنید.`;
  const deliveries: {
    adminTelegramId: number;
    headerMessageId?: number;
    copiedMessageId?: number;
  }[] = [];
  for (const adminId of adminTelegramIds()) {
    try {
      const headerMsg = await PersianPoemsTelegramBot.bot.api.sendMessage(
        adminId,
        header,
        { parse_mode: "HTML" }
      );
      const copied = await PersianPoemsTelegramBot.bot.api.copyMessage(
        adminId,
        msg.chat.id,
        msg.message_id
      );
      deliveries.push({
        adminTelegramId: adminId,
        headerMessageId: headerMsg.message_id,
        copiedMessageId: copied.message_id,
      });
    } catch (e) {
      console.warn("contact delivery to admin failed", adminId, e);
    }
  }
  await ContactMessage.updateOne({ _id: doc._id }, { $set: { deliveries } });
  saveAnalyticsEvent(ctx, "contact_sent", { kind });
  await ctx.reply("پیامت رسید ✅ مدیر همین‌جا جوابت رو می‌ده.");
}

/** Admin replying to a contact header/copy -> relay to the user. */
async function handleAdminReply(ctx: Context): Promise<boolean> {
  const from = ctx.from;
  const msg = ctx.message;
  if (!from || !msg || !isAdmin(from.id)) return false;
  const replyTo = msg.reply_to_message?.message_id;
  if (!replyTo) return false;
  const doc = await ContactMessage.findOne({
    $or: [
      { "deliveries.headerMessageId": replyTo },
      { "deliveries.copiedMessageId": replyTo },
    ],
    "deliveries.adminTelegramId": from.id,
  });
  if (!doc) return false;

  try {
    if (msg.text) {
      await PersianPoemsTelegramBot.bot.api.sendMessage(
        doc.userChatId,
        `💬 <b>پاسخ مدیر:</b>\n${escapeHtml(msg.text)}`,
        { parse_mode: "HTML" }
      );
    } else {
      await PersianPoemsTelegramBot.bot.api.sendMessage(
        doc.userChatId,
        "💬 <b>پاسخ مدیر:</b>",
        { parse_mode: "HTML" }
      );
      await PersianPoemsTelegramBot.bot.api.copyMessage(
        doc.userChatId,
        msg.chat.id,
        msg.message_id
      );
    }
    await ContactMessage.updateOne(
      { _id: doc._id },
      {
        $set: { read: true },
        $push: {
          adminReplies: {
            adminTelegramId: from.id,
            text: msg.text ?? msg.caption ?? `[${msg.photo ? "photo" : "media"}]`,
            at: new Date(),
          },
        },
      }
    );
    saveAnalyticsEvent(ctx, "contact_admin_reply");
    await ctx.reply("پاسخت برای کاربر ارسال شد ✅");
  } catch (e) {
    console.warn("contact relay to user failed", e);
    await ctx.reply("ارسال پاسخ ناموفق بود؛ شاید کاربر ربات را بلاک کرده باشد.");
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Registration                                                        */
/* ------------------------------------------------------------------ */

function addAdminAndContactHandlers(): void {
  const bot = PersianPoemsTelegramBot.bot;

  bot.command("admin", async (ctx) => {
    saveAnalyticsEvent(ctx, "admin_command");
    await showAdminPanel(ctx);
  });
  bot.command("contact", async (ctx) => {
    await startContact(ctx);
  });
  bot.command("cancel", async (ctx) => {
    if (ctx.from) {
      pending.delete(ctx.from.id);
      broadcastDrafts.delete(ctx.from.id);
    }
    await ctx.reply("لغو شد. 🌿");
  });

  bot.callbackQuery(/^admin_panel$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    saveAnalyticsEvent(ctx, "admin_panel");
    await showAdminPanel(ctx);
  });
  bot.callbackQuery(/^admin_contacts$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    saveAnalyticsEvent(ctx, "admin_contacts");
    await showContactInbox(ctx);
  });
  bot.callbackQuery(/^admin_sponsor$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    saveAnalyticsEvent(ctx, "admin_sponsor_panel");
    await showSponsorPanel(ctx);
  });
  bot.callbackQuery(/^admin_sponsor_set$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (!isAdmin(ctx.from?.id) || !ctx.from) return;
    setPending(ctx.from.id, "sponsor_channel");
    await ctx.reply(
      "📢 کانال اسپانسر را مشخص کنید:\n" +
        "• کانال عمومی: @username کانال را بفرستید\n" +
        "• کانال خصوصی: آیدی عددی کانال (مثل -1001234567890) یا یک پیام فورواردشده از کانال را بفرستید\n\n" +
        "در هر دو حالت ربات باید در کانال ادمین باشد تا عضویت کاربران را بررسی کند.\nبرای لغو: /cancel"
    );
  });
  bot.callbackQuery(/^admin_sponsor_invite$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (!isAdmin(ctx.from?.id) || !ctx.from) return;
    setPending(ctx.from.id, "sponsor_invite");
    await ctx.reply(
      "🔗 لینک دعوت کانال را بفرستید، مثل https://t.me/+AbCdEfGh\nبرای لغو: /cancel"
    );
  });
  bot.callbackQuery(/^admin_sponsor_toggle$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await toggleSponsor(ctx);
  });
  bot.callbackQuery(/^admin_sponsor_remove$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (!isAdmin(ctx.from?.id)) return;
    await saveSponsorChannel(null);
    saveAnalyticsEvent(ctx, "admin_sponsor_removed");
    await ctx.reply("کانال اسپانسر حذف شد و عضویت اجباری خاموش است.", {
      reply_markup: sponsorKeyboard(null),
    });
  });
  bot.callbackQuery(/^admin_broadcast$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await startBroadcast(ctx);
  });
  bot.callbackQuery(/^admin_broadcast_confirm$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await runBroadcast(ctx);
  });
  bot.callbackQuery(/^admin_broadcast_cancel$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (ctx.from) broadcastDrafts.delete(ctx.from.id);
    await ctx.reply("ارسال همگانی لغو شد.");
  });
  bot.callbackQuery(/^contact_start$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await startContact(ctx);
  });
  bot.callbackQuery(/^contact_cancel$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (ctx.from) pending.delete(ctx.from.id);
    await ctx.reply("لغو شد. 🌿");
  });

  // Plain messages: admin reply relay first, then pending compose flows.
  // Commands never reach here (their handlers don't call next()).
  bot.on("message", async (ctx) => {
    if (await handleAdminReply(ctx)) return;
    if (!ctx.from) return;
    const kind = takePending(ctx.from.id);
    if (kind === "contact") {
      await handleContactMessage(ctx);
    } else if (kind === "sponsor_channel") {
      await handleSponsorChannelInput(ctx);
    } else if (kind === "sponsor_invite") {
      await handleSponsorInviteInput(ctx);
    } else if (kind === "broadcast") {
      if (!isAdmin(ctx.from.id)) return;
      const text = ctx.message?.text?.trim();
      if (!text) {
        await ctx.reply("پیام همگانی باید متن باشد؛ دوباره از پنل شروع کنید.");
        return;
      }
      await previewBroadcast(ctx, text);
    }
  });
}

export {
  addAdminAndContactHandlers,
  buildContactInboxRichHtml,
  showAdminPanel,
  sponsorKeyboard,
  sponsorStatusText,
  startContact,
};
