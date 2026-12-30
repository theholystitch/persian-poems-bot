import { Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../services/analytics";
import { createPoemPageToken } from "../services/poem-nav-tokens";
import {
  addFavoriteCardRow,
  addShareButton,
  prepareFavoriteCardRow,
} from "./poem-display";
import { dangerLabel, primaryLabel, successLabel } from "./button-style";
import { buildMainKeyboard, MAIN_MENU_BACK_CALLBACK } from "./main-menu-keyboard";
import { fullPoetName } from "./poet-pool";
import { editMessageOrReply } from "./menu-delivery";
import { pickRandomPoemFromPool } from "./random-poem";
import {
  buildRandomVerseRichHtml,
  editOrSendRich,
  escapeHtml,
  pairVerses,
  pickRandomCouplet,
  verseLines,
} from "./rich-message";

/**
 * «بیت تصادفی» (like Ganjoor's site): one random بیت from a random poem of a
 * random pool poet — replaces the old «شعر تصادفی» flow per * feedback (2026-12-30). «خواندن کامل شعر» opens the source poem paginated.
 */
async function selectAndRenderRandomVerse(ctx: Context): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const picked = await pickRandomPoemFromPool();
      if (!picked) continue;
      const rows = pairVerses(verseLines(picked.poemText));
      const couplet = pickRandomCouplet(rows);
      if (!couplet) continue;
      const coupletIndex = rows.indexOf(couplet);

      const poet = picked.poem.link.replace(/^\//, "").split("/")[0] ?? "";
      saveAnalyticsEvent(ctx, "beyt_view", {
        poet,
        poetLabel: picked.poem.poetLabel,
        title: picked.poem.title,
        link: picked.poem.link,
      });

      const fullTokenId = await createPoemPageToken({
        link: picked.poem.link,
        title: picked.poem.title,
        poetLabel: picked.poem.poetLabel,
      });
      const kb = new InlineKeyboard()
        .text(successLabel("🎲 یک بیت دیگر"), "random_beyt_more_fa")
        .row()
        .text(primaryLabel("خواندن کامل شعر"), `full:${fullTokenId}`)
        .row()
        .url(
          primaryLabel("مطالعه در وبسایت گنجور"),
          `https://ganjoor.net${picked.poem.link}`
        )
        .row();
      addShareButton(
        kb,
        { ...picked.poem, excerpt: couplet.filter(Boolean).join(" / ") },
        ctx.me?.username,
        `beyt:${picked.poem.link}:${coupletIndex}`
      );
      const prepared = await prepareFavoriteCardRow({
        actorUserId: ctx.from?.id,
        type: "beyt",
        poem: { ...picked.poem, excerpt: couplet.filter(Boolean).join(" / ") },
        beytIndex: coupletIndex,
      });
      if (prepared) addFavoriteCardRow(kb, prepared.tokenId, prepared.favorited);
      kb.text(dangerLabel("بازگشت"), MAIN_MENU_BACK_CALLBACK);

      const html = buildRandomVerseRichHtml({
        couplet,
        poetLabel: picked.poem.poetLabel,
      });
      try {
        await editOrSendRich(ctx, html, kb);
      } catch (e) {
        console.warn("rich random verse failed, falling back to plain", e);
        const plain =
          `<b>بیت تصادفی</b>\n\n${escapeHtml(couplet[0])}` +
          (couplet[1] ? `\n${escapeHtml(couplet[1])}` : "") +
          `\n\nشاعر: «${escapeHtml(fullPoetName(picked.poem.poetLabel))}»`;
        await editMessageOrReply(ctx, plain, {
          parse_mode: "HTML",
          reply_markup: kb,
        });
      }
      return;
    } catch (e) {
      console.error("random verse attempt failed", e);
    }
  }
  const err = "متأسفانه دریافت بیت تصادفی با خطا مواجه شد. لطفاً دوباره تلاش کنید.";
  const errKb = buildMainKeyboard(ctx.from?.id);
  await editMessageOrReply(ctx, err, { reply_markup: errKb });
}

export { selectAndRenderRandomVerse };
