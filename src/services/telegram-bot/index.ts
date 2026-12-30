import { Bot, Context, session, SessionFlavor } from "grammy";
import TelegramBotMenu from "./menu/create-menu";
import { Menu } from "@grammyjs/menu";

import * as dotenv from "dotenv";
import { installBotErrorHandler } from "./bot-error-handler";
dotenv.config();

function resolveBotToken(): string {
  const single = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (single) return single;
  if (process.env.NODE_ENV === "development") {
    const dev = process.env.TELEGRAM_BOT_API_TOKEN_DEV?.trim();
    if (dev) return dev;
  }
  const prod = process.env.TELEGRAM_BOT_API_TOKEN_PROD?.trim();
  if (prod) return prod;
  throw new Error(
    "Set TELEGRAM_BOT_TOKEN (recommended) or TELEGRAM_BOT_API_TOKEN_DEV / TELEGRAM_BOT_API_TOKEN_PROD"
  );
}

/**
 * Safety net for uneditable messages: an `editMessageText` on a photo card,
 * rich message or inline message may be rejected («there is no text in the
 * message to edit»). When that happens, deliver the same content as a NEW
 * message instead of leaving the user stuck with an error. Covers plain
 * text payloads (sendMessage) and rich payloads (sendRichMessage);
 * inline-only edits with nowhere to deliver are swallowed after logging.
 * "message is not modified" stays an error for callers that check it.
 */
function installPlainEditFallback(bot: Bot): void {
  bot.api.config.use(async (prev, method, payload, signal) => {
    try {
      return await prev(method, payload, signal);
    } catch (e) {
      const p = payload as {
        text?: unknown;
        rich_message?: unknown;
        chat_id?: number | string;
        inline_message_id?: string;
        parse_mode?: string;
        reply_markup?: unknown;
      };
      const description =
        e && typeof e === "object" && "description" in e
          ? String((e as { description?: unknown }).description ?? "")
          : "";
      if (/not modified/i.test(description)) throw e;
      if (method === "editMessageReplyMarkup" || method === "editMessageCaption") {
        console.warn(`${method} refused, ignoring:`, description);
        return true as never;
      }
      if (method !== "editMessageText") throw e;
      if (p.chat_id !== undefined && typeof p.text === "string") {
        console.warn("plain edit failed, sending as new message:", description);
        return prev(
          "sendMessage",
          {
            chat_id: p.chat_id,
            text: p.text,
            ...(p.parse_mode ? { parse_mode: p.parse_mode } : {}),
            ...(p.reply_markup ? { reply_markup: p.reply_markup } : {}),
          } as never,
          signal
        );
      }
      if (p.chat_id !== undefined && p.rich_message) {
        console.warn("rich edit failed, sending as new message:", description);
        return prev(
          "sendRichMessage" as never,
          {
            chat_id: p.chat_id,
            rich_message: p.rich_message,
            ...(p.reply_markup ? { reply_markup: p.reply_markup } : {}),
          } as never,
          signal
        );
      }
      if (p.inline_message_id) {
        console.warn("inline edit refused, nowhere to deliver:", description);
        return true as never;
      }
      throw e;
    }
  });
}

class TelegramBot extends TelegramBotMenu {
  bot: Bot;
  readonly token: string;

  constructor() {
    super();
    this.token = resolveBotToken();
    // agent: undefined — grammY's default explicit https.Agent bypasses the
    // env proxy (EPROTO); with NODE_USE_ENV_PROXY=1 Node's fetch must own
    // the agent so api.telegram.org goes through the egress proxy.
    this.bot = new Bot(this.token, {
      client: { baseFetchConfig: { agent: undefined } },
    });
    installBotErrorHandler(this.bot);
    installPlainEditFallback(this.bot);
  }

  /** Resolves only when polling stops; logs once the bot is up via `onStart`. */
  async startPolling(): Promise<void> {
    await this.bot.start({
      // Explicit list: a previous getUpdates/webhook allowed_updates setting
      // is sticky on Telegram's side, so name every type we handle —
      // inline_query included — instead of relying on the default set.
      allowed_updates: [
        "message",
        "edited_message",
        "callback_query",
        "inline_query",
        "chosen_inline_result",
        "my_chat_member",
      ],
      onStart: (me) => console.log(`Bot running (long polling) as @${me.username}`),
    });
  }

  async stop(): Promise<void> {
    await this.bot.stop();
  }

  getInstance() {
    return this.bot;
  }

  sendMessage() {}

  addOnEventHandler(event: string, callBack: (ctx: Context) => void) {
    this.bot.on(event as never, callBack);
  }

  addCommandEventListener(event: string, callBack: (ctx: Context) => void) {
    this.bot.command(event, callBack);
  }

  useSession(sessionInitials?: Record<string, unknown>) {
    const seed = sessionInitials ?? {};
    this.bot.use(
      session({ initial: () => ({ ...seed }) }) as never
    );
  }

  addMenu({
    menu,
    commandName,
    menuTitle,
  }: {
    menu: Menu<Context>;
    commandName: string;
    menuTitle: string;
  }) {
    this.bot.use(menu);

    const onMenuCommandCallBack = async (ctx: Context) => {
      await ctx.reply(menuTitle, { reply_markup: menu });
    };

    this.bot.command(commandName, onMenuCommandCallBack);
  }

  setLanguage = (ctx: Context & SessionFlavor<Record<string, unknown>>, lang: "en" | "fa") => {
    ctx.session.langauge = lang;
  };
}

const PersianPoemsTelegramBot = new TelegramBot();

export { TelegramBot };
export default PersianPoemsTelegramBot;
