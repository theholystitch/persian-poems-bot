import type { Bot } from "grammy";
import { scrubError } from "./scrub-secrets";

/** Bot username for share links; `bot.init()` is idempotent, so this is safe before any update arrived. */
async function getBotUsername(bot: Bot): Promise<string | undefined> {
  try {
    await bot.init();
    return bot.botInfo.username;
  } catch (e) {
    console.warn("bot identity: getMe failed", scrubError(e));
    return undefined;
  }
}

/**
 * Inline mode (@bot in any chat) must be enabled in BotFather (/setinline).
 * Detected via getMe at startup and re-checked periodically; share buttons
 * use switch_inline_query when on, rich t.me/share/url text when off.
 */
let inlineSupported = false;
let inlineModeLogged = false;

function isInlineSupported(): boolean {
  return inlineSupported;
}

async function detectInlineSupport(bot: Bot): Promise<boolean> {
  try {
    const me = await bot.api.getMe();
    const now = Boolean(
      (me as { supports_inline_queries?: boolean }).supports_inline_queries
    );
    if (now !== inlineSupported || !inlineModeLogged) {
      inlineModeLogged = true;
      console.log(
        `inline mode: supports_inline_queries=${now} (share buttons: ${
          now ? "switch_inline_query" : "rich share-url fallback"
        })`
      );
    }
    inlineSupported = now;
  } catch (e) {
    console.warn("inline mode: getMe failed", scrubError(e));
  }
  return inlineSupported;
}

export { detectInlineSupport, getBotUsername, isInlineSupported };
