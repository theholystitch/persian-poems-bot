import type { Context, InlineKeyboard } from "grammy";

/**
 * Poem keyboards use these callbacks; menu-only keyboards do not.
 * Used to avoid editMessageText on poem messages (which would replace the text).
 */
function isPoemKeyboardMessage(msg: {
  reply_markup?: { inline_keyboard?: { callback_data?: string }[][] };
}): boolean {
  const rows = msg.reply_markup?.inline_keyboard;
  if (!rows) return false;
  for (const row of rows) {
    for (const btn of row) {
      const cd = btn.callback_data;
      if (typeof cd !== "string") continue;
      if (
        cd.startsWith("pnv:") ||
        cd.startsWith("pg:") ||
        cd.startsWith("full:") ||
        cd === "random_beyt_more_fa" ||
        cd === "random_poem_more_fa"
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * When the user tapped a button on a poem message, the next menu must be a **new**
 * message so poem chunks stay in the chat.
 */
function shouldSendMenuAsNewMessage(ctx: Context): boolean {
  void ctx;
  return false;
}

/** For poets' createX(ctx, mode) helpers. */
function poemAwareMenuMode(ctx: Context): "replyMessage" | "editMessage" {
  void ctx;
  return "editMessage";
}

type MaybeRichMessage = {
  text?: string;
  caption?: string;
  photo?: unknown;
  rich_message?: unknown;
  [key: string]: unknown;
};

const MEDIA_KEYS = [
  "photo", "video", "animation", "document", "audio", "voice",
  "video_note", "sticker", "location", "venue", "contact", "poll", "dice",
];

/**
 * Can this callback message take a PLAIN editMessageText? Only real text
 * messages can. Photo/caption cards (کارت تصویری فال), rich messages and
 * inline messages reject plain edits with «there is no text in the message
 * to edit» — those must get a NEW message instead (2026-12-30).
 */
function canEditPlainText(ctx: Context): boolean {
  const msg = ctx.callbackQuery?.message as MaybeRichMessage | undefined;
  if (!msg || ctx.callbackQuery?.inline_message_id) return false;
  if (typeof msg.text !== "string" || msg.rich_message) return false;
  return !MEDIA_KEYS.some((k) => msg[k] !== undefined);
}

/**
 * Can this callback message take a RICH edit (editMessageText with
 * rich_message)? Text and rich messages can; photo/media cards cannot.
 */
function canEditRichText(ctx: Context): boolean {
  const msg = ctx.callbackQuery?.message as MaybeRichMessage | undefined;
  if (!msg || ctx.callbackQuery?.inline_message_id) return false;
  if (MEDIA_KEYS.some((k) => msg[k] !== undefined)) return false;
  return typeof msg.text === "string" || Boolean(msg.rich_message);
}

/**
 * One text bubble: edit the message from an inline callback when it is a
 * plain text message; otherwise send a new message (photo/rich/inline
 * callbacks, slash commands). Never throws for uneditable messages.
 */
async function editMessageOrReply(
  ctx: Context,
  text: string,
  options: { reply_markup?: InlineKeyboard; parse_mode?: "HTML" }
): Promise<unknown> {
  if (canEditPlainText(ctx)) {
    try {
      return await ctx.editMessageText(text, options);
    } catch (e) {
      const desc =
        e && typeof e === "object" && "description" in e
          ? String((e as { description?: unknown }).description ?? "")
          : "";
      if (/not modified/i.test(desc)) return undefined;
      console.warn("plain edit refused, sending new message:", desc);
    }
  }
  if (ctx.chat) return ctx.reply(text, options);
  // Inline message with no chat to reply into: try the inline edit, and
  // swallow refusal — there is nowhere else to deliver.
  try {
    return await ctx.editMessageText(text, options);
  } catch (e) {
    console.warn("inline edit refused, nowhere to deliver:", e);
    return undefined;
  }
}

export {
  canEditPlainText,
  canEditRichText,
  editMessageOrReply,
  isPoemKeyboardMessage,
  poemAwareMenuMode,
  shouldSendMenuAsNewMessage,
};
