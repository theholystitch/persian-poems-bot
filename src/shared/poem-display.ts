import { Context, InlineKeyboard } from "grammy";
import {
  createPoemActionToken,
  createPoemNavToken,
} from "../services/poem-nav-tokens";
import { isFavorite, type FavoriteType } from "../services/favorites";
import { type PoemRef } from "../services/users/poems";
import {
  DAILY_DIGEST_OFF_BUTTON_LABEL,
  DAILY_DIGEST_OFF_INLINE_CALLBACK,
  DAILY_FAL_OFF_BUTTON_LABEL,
  DAILY_FAL_OFF_INLINE_CALLBACK,
} from "./daily-digest-callbacks";
import { dangerLabel, primaryLabel, successLabel } from "./button-style";
import { isInlineSupported } from "./bot-identity";
import { fullPoetName } from "./poet-pool";
import { falTafsirCallback, ghazalNumberFromLink } from "./fal-interpretation";

export type PoemListNav = {
  author: string;
  indexPath: string;
  listIndex: number;
  listLength: number;
  backCallback: string;
  poetLabel: string;
};

export type BuildPoemKeyboardOptions = {
  /** ◀ / ▶ در همان فهرست گنجور (فقط وقتی بیش از یک شعر در فهرست است). */
  listNav?: PoemListNav | null;
  /** زیر شعر کاملِ بیت تصادفی: یک ردیف «یک بیت دیگر». */
  verseActions?: boolean;
  /** زیر شعر روزانه: یک ردیف «خاموش کردن شعر روزانه». */
  dailyDigestActions?: boolean;
  /** زیر فال روزانه: یک ردیف «خاموش کردن فال روزانه». */
  dailyFalActions?: boolean;
  /** برای ارسال زمان‌بندی‌شده بدون ctx معمولی. */
  actorUserId?: number;
  /** For the share button when there is no ctx (scheduled sends); from ctx.me otherwise. */
  botUsername?: string;
  /** Inline-mode share query override (e.g. `beyt:<link>:<index>`); default `poem:<link>`. */
  shareQuery?: string;
  /** Fal ghazal: green «🔮 تفسیر فال» + «فال دیگر» rows; share carries ghazal+interpretation. */
  falActions?: boolean;
  /** Interpretation already appended in-message: hide the تفسیر button. */
  falInterpretationShown?: boolean;
  /** Favorite kind for the ❤️ button (default: fal when falActions, else poem). */
  favoriteType?: FavoriteType;
  /** Couplet index when favoriteType is beyt. */
  beytIndex?: number;
  /** Skip the ❤️/🖼 row (e.g. channel-like posts). */
  hideFavoriteCard?: boolean;
};

const SHARE_BUTTON_LABEL = "ارسال برای دوستان";

/** Attribution footer carried by every shared message. */
function shareAttribution(botUsername: string): string {
  return `📜 از ربات شعر فارسی\n@${botUsername}`;
}

/**
 * Keep a poem-share heading to one tidy line. Ganjoor section titles can run
 * for several lines, so anything over ~60 characters is cut at a word
 * boundary (when a sensible one exists) and marked with «…».
 */
function truncateShareHeading(heading: string, maxLength = 60): string {
  const normalized = heading.replace(/\s+/g, " ").trim();
  const chars = Array.from(normalized);
  if (chars.length <= maxLength) return normalized;

  const prefix = chars.slice(0, maxLength - 1).join("");
  const boundary = prefix.lastIndexOf(" ");
  const cut = boundary >= Math.floor(maxLength * 0.65)
    ? prefix.slice(0, boundary)
    : prefix;
  return `${cut.trimEnd().replace(/[،؛:：\-–—]+$/u, "")}…`;
}

/**
 * Rich share caption, same tidy layout as the inline card: heading, verses,
 * blank line, «شاعر: «نام کامل»», blank line, attribution + @id. بیت shares
 * pass «بیت تصادفی» as the heading so the source/section title never appears;
 * poem-share titles are truncated when very long.
 */
function buildShareText(
  poem: PoemRef,
  botUsername: string,
  options?: { heading?: string; extraText?: string }
): string {
  const heading = truncateShareHeading(
    options?.heading ?? poem.title ?? "شعر فارسی"
  ) || "شعر فارسی";
  const excerpt = poem.excerpt
    ? `\n\n${poem.excerpt.split(" / ").join("\n")}`
    : "";
  const extra = options?.extraText ? `\n\n${options.extraText}` : "";
  return (
    `${heading}${excerpt}\n\nشاعر: «${fullPoetName(poem.poetLabel)}»${extra}` +
    `\n\n${shareAttribution(botUsername)}`
  );
}

/**
 * Telegram's native share sheet (fallback while inline mode is off in
 * BotFather): Ganjoor URL + rich caption with attribution.
 */
function buildShareUrl(
  poem: PoemRef,
  botUsername: string,
  options?: { heading?: string; extraText?: string }
): string {
  const ganjoorUrl = `https://ganjoor.net${poem.link}`;
  const text = buildShareText(poem, botUsername, options);
  return `https://t.me/share/url?url=${encodeURIComponent(ganjoorUrl)}&text=${encodeURIComponent(text)}`;
}

/**
 * «ارسال برای دوستان» row: switch_inline_query (shared message gets buttons
 * + attribution via the inline handler) when inline mode is enabled,
 * otherwise the rich share-url fallback.
 */
function addShareButton(
  kb: InlineKeyboard,
  poem: PoemRef,
  botUsername: string | undefined,
  shareQuery?: string,
  shareExtraText?: string
): void {
  if (isInlineSupported()) {
    kb.switchInline(
      primaryLabel(SHARE_BUTTON_LABEL),
      shareQuery ?? `poem:${poem.link}`
    ).row();
  } else if (botUsername) {
    const heading = shareQuery?.startsWith("beyt:")
      ? "بیت تصادفی"
      : shareQuery?.startsWith("fal:")
        ? "فال حافظ"
        : undefined;
    kb.url(
      primaryLabel(SHARE_BUTTON_LABEL),
      buildShareUrl(poem, botUsername, { heading, extraText: shareExtraText })
    ).row();
  }
}

/**
 * ❤️ علاقه‌مندی row, backed by one action token. The 🖼 کارت تصویری
 * button rides along only for فال حافظ (scope: fal cards only).
 */
function addFavoriteCardRow(
  kb: InlineKeyboard,
  actionTokenId: string,
  favorited: boolean,
  showCard = false
): void {
  kb.text(
    favorited ? successLabel("❤️ علاقه‌مندی") : primaryLabel("🤍 علاقه‌مندی"),
    `fav:${actionTokenId}`
  );
  if (showCard) {
    kb.text(successLabel("🖼 کارت تصویری"), `card:${actionTokenId}`);
  }
  kb.row();
}

/**
 * Create the action token + resolve current favorite state for the actor.
 * Best-effort: on Mongo failure the row is simply omitted (null).
 */
async function prepareFavoriteCardRow(opts: {
  actorUserId?: number;
  type: FavoriteType;
  poem: PoemRef;
  beytIndex?: number;
}): Promise<{ tokenId: string; favorited: boolean } | null> {
  try {
    const [tokenId, favorited] = await Promise.all([
      createPoemActionToken({
        actionType: opts.type,
        link: opts.poem.link,
        title: opts.poem.title,
        poetLabel: opts.poem.poetLabel,
        beytIndex: opts.beytIndex,
        snippet: opts.poem.excerpt,
      }),
      isFavorite(opts.actorUserId, opts.type, opts.poem.link, opts.beytIndex),
    ]);
    return { tokenId, favorited };
  } catch (e) {
    console.warn("favorite/card row preparation failed", e);
    return null;
  }
}

async function buildPoemActionKeyboard(
  ctx: Context | undefined,
  poem: PoemRef,
  backCallbackData: string,
  options?: BuildPoemKeyboardOptions
): Promise<InlineKeyboard> {
  const kb = new InlineKeyboard();
  const falNumber = options?.falActions ? ghazalNumberFromLink(poem.link) : null;
  let falOtherPlaced = false;
  if (falNumber != null && !options?.falInterpretationShown) {
    kb.text(successLabel("🔮 تفسیر فال"), falTafsirCallback(falNumber))
      .text(successLabel("🔮 فال دیگر"), "hafez_get_fal")
      .row();
    falOtherPlaced = true;
  }
  kb.url(primaryLabel("مطالعه در وبسایت گنجور"), `https://ganjoor.net${poem.link}`)
    .row();

  const botUsername = options?.botUsername ?? ctx?.me?.username;
  const shareQuery =
    options?.shareQuery ?? (falNumber != null ? `fal:${poem.link}` : undefined);
  const shareExtraText =
    falNumber != null
      ? "🔮 تفسیر کامل فال در ربات شعر فارسی"
      : undefined;
  addShareButton(kb, poem, botUsername, shareQuery, shareExtraText);

  if (!options?.hideFavoriteCard) {
    const prepared = await prepareFavoriteCardRow({
      actorUserId: options?.actorUserId ?? ctx?.from?.id,
      type: options?.favoriteType ?? (falNumber != null ? "fal" : "poem"),
      poem,
      beytIndex: options?.beytIndex,
    });
    if (prepared) {
      if (falNumber != null && !falOtherPlaced) {
        // Interpretation already shown: ONE tidy row of three —
        // [🔮 فال دیگر][🖼 کارت تصویری][🤍/❤️ علاقه‌مندی].
        // (Never pop/rebuild rows here: grammy's .row() leaves an empty
        // current row last, so popping it appended 3 more buttons onto
        // the ❤️/🖼 row — the duplicated 5-button row saw.)
        kb.text(successLabel("🔮 فال دیگر"), "hafez_get_fal")
          .text(successLabel("🖼 کارت تصویری"), `card:${prepared.tokenId}`)
          .text(
            prepared.favorited
              ? successLabel("❤️ علاقه‌مندی")
              : primaryLabel("🤍 علاقه‌مندی"),
            `fav:${prepared.tokenId}`
          )
          .row();
        falOtherPlaced = true;
      } else {
        addFavoriteCardRow(
          kb,
          prepared.tokenId,
          prepared.favorited,
          falNumber != null
        );
      }
    }
  }
  if (falNumber != null && !falOtherPlaced) {
    kb.text(successLabel("🔮 فال دیگر"), "hafez_get_fal").row();
  }

  const nav = options?.listNav;
  if (nav && nav.listLength > 1) {
    const navId = await createPoemNavToken({
      author: nav.author,
      indexPath: nav.indexPath,
      listIndex: nav.listIndex,
      backCallback: nav.backCallback,
      poetLabel: nav.poetLabel,
    });
    const hasPrev = nav.listIndex > 0;
    const hasNext = nav.listIndex < nav.listLength - 1;
    if (hasPrev && hasNext) {
      kb.text(primaryLabel("◀ قبلی"), `pnv:${navId}:p`).text(primaryLabel("بعدی ▶"), `pnv:${navId}:n`);
    } else if (hasPrev) {
      kb.text(primaryLabel("◀ قبلی"), `pnv:${navId}:p`);
    } else if (hasNext) {
      kb.text(primaryLabel("بعدی ▶"), `pnv:${navId}:n`);
    }
    kb.row();
  }

  if (options?.verseActions) {
    kb.text(successLabel("🎲 یک بیت دیگر"), "random_beyt_more_fa").row();
  }

  if (options?.dailyDigestActions) {
    kb.text(dangerLabel(DAILY_DIGEST_OFF_BUTTON_LABEL), DAILY_DIGEST_OFF_INLINE_CALLBACK).row();
  }

  if (options?.dailyFalActions) {
    kb.text(dangerLabel(DAILY_FAL_OFF_BUTTON_LABEL), DAILY_FAL_OFF_INLINE_CALLBACK).row();
  }

  kb.text(dangerLabel("بازگشت"), backCallbackData);

  return kb;
}

export {
  addFavoriteCardRow,
  addShareButton,
  buildPoemActionKeyboard,
  buildShareText,
  buildShareUrl,
  prepareFavoriteCardRow,
  shareAttribution,
  truncateShareHeading,
  SHARE_BUTTON_LABEL,
};
