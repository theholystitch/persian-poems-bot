import { Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../services/analytics";
import { createPoemPageToken } from "../services/poem-nav-tokens";
import { dangerLabel, primaryLabel, successLabel } from "./button-style";
import { MAIN_MENU_BACK_CALLBACK } from "./main-menu-keyboard";
import { MOODS, moodById, type Mood, type MoodSeed } from "./mood-data";
import {
  addFavoriteCardRow,
  addShareButton,
  prepareFavoriteCardRow,
} from "./poem-display";
import { fullPoetName } from "./poet-pool";
import { editMessageOrReply } from "./menu-delivery";
import { pickRandomPoemFromPool } from "./random-poem";
import {
  buildRandomVerseRichHtml,
  editOrSendRich,
  escapeHtml,
  pairVerses,
  verseLines,
} from "./rich-message";

/**
 * «💭 حال‌وهوا»: pick a mood, get a بیت that fits it. Curated seeds
 * (mood-data.ts, verified against Ganjoor) carry quality; ~40% of rolls try
 * keyword-scored random poems first for variety and fall back to a seed.
 */

export const MOOD_MENU_CALLBACK = "menu_mood";

const MOOD_MENU_INTRO_HTML =
  "💭 <b>حال‌وهوا</b>\n\n" +
  "حالت چطوره؟ یکی رو انتخاب کن تا بیتی برات بیارم که به همون حال بخوره:";

export function buildMoodKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  MOODS.forEach((mood, i) => {
    kb.text(successLabel(`${mood.emoji} ${mood.labelFa}`), `mood:${mood.id}`);
    if (i % 2 === 1) kb.row();
  });
  kb.text(dangerLabel("بازگشت به منوی اصلی"), MAIN_MENU_BACK_CALLBACK);
  return kb;
}

export async function showMoodMenu(ctx: Context): Promise<void> {
  const opts = { reply_markup: buildMoodKeyboard(), parse_mode: "HTML" as const };
  await editMessageOrReply(ctx, MOOD_MENU_INTRO_HTML, opts);
}

/** Normalize Persian/Arabic variants for keyword matching. */
export function normalizeFa(text: string): string {
  return text
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/‌/g, " ")
    .replace(/[ً-ٰٟ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Keyword hits in a couplet (each keyword counted once). */
export function scoreCouplet(couplet: [string, string], mood: Mood): number {
  const text = normalizeFa(`${couplet[0]} ${couplet[1]}`);
  return mood.keywords.reduce(
    (n, kw) => n + (text.includes(normalizeFa(kw)) ? 1 : 0),
    0
  );
}

export function pickMoodSeed(
  mood: Mood,
  rng: () => number = Math.random
): MoodSeed {
  const idx = Math.min(
    mood.seeds.length - 1,
    Math.floor(rng() * mood.seeds.length)
  );
  return mood.seeds[idx] as MoodSeed;
}

type MoodPick = {
  couplet: [string, string];
  poetLabel: string;
  link: string;
  title: string;
  coupletIndex: number;
  source: "seed" | "random";
};

/**
 * Keyword-scored random variety: try a few random pool poems and keep the
 * best-scoring couplet; require >=2 keyword hits so the mood actually fits.
 */
async function pickKeywordCouplet(mood: Mood): Promise<MoodPick | null> {
  const holder: { best: (MoodPick & { score: number }) | null } = { best: null };
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const picked = await pickRandomPoemFromPool();
      if (!picked) continue;
      const rows = pairVerses(verseLines(picked.poemText));
      rows.forEach((couplet, i) => {
        if (!couplet[0] || !couplet[1]) return;
        const score = scoreCouplet(couplet, mood);
        if (score >= 2 && (!holder.best || score > holder.best.score)) {
          holder.best = {
            couplet,
            poetLabel: picked.poem.poetLabel,
            link: picked.poem.link,
            title: picked.poem.title,
            coupletIndex: i,
            source: "random",
            score,
          };
        }
      });
      if (holder.best && holder.best.score >= 3) break;
    } catch (e) {
      console.error("mood keyword attempt failed", mood.id, e);
    }
  }
  return holder.best;
}

async function renderMoodBeyt(ctx: Context, mood: Mood): Promise<void> {
  let pick: MoodPick | null = null;
  if (Math.random() < 0.4) pick = await pickKeywordCouplet(mood);
  if (!pick) {
    const seed = pickMoodSeed(mood);
    pick = {
      couplet: [seed.m1, seed.m2],
      poetLabel: seed.poetLabel,
      link: seed.link,
      title: "",
      coupletIndex: seed.coupletIndex,
      source: "seed",
    };
  }

  const poet = pick.link.replace(/^\//, "").split("/")[0] ?? "";
  saveAnalyticsEvent(ctx, "mood_view", {
    mood: mood.id,
    poet,
    poetLabel: pick.poetLabel,
    link: pick.link,
    source: pick.source,
  });

  const excerpt = pick.couplet.filter(Boolean).join(" / ");
  const poemRef = {
    link: pick.link,
    title: pick.title,
    poetLabel: pick.poetLabel,
    excerpt,
  };
  const fullTokenId = await createPoemPageToken({
    link: pick.link,
    title: pick.title,
    poetLabel: pick.poetLabel,
  }).catch(() => null);

  const kb = new InlineKeyboard()
    .text(successLabel(`${mood.emoji} یک بیت دیگر از همین حال`), `mood_more:${mood.id}`)
    .row();
  if (fullTokenId) {
    kb.text(primaryLabel("خواندن کامل شعر"), `full:${fullTokenId}`).row();
  }
  kb.url(primaryLabel("مطالعه در وبسایت گنجور"), `https://ganjoor.net${pick.link}`).row();
  addShareButton(kb, poemRef, ctx.me?.username, `beyt:${pick.link}:${pick.coupletIndex}`);
  const prepared = await prepareFavoriteCardRow({
    actorUserId: ctx.from?.id,
    type: "beyt",
    poem: poemRef,
    beytIndex: pick.coupletIndex,
  });
  if (prepared) addFavoriteCardRow(kb, prepared.tokenId, prepared.favorited);
  kb.text(primaryLabel("💭 حال‌های دیگر"), MOOD_MENU_CALLBACK)
    .text(dangerLabel("بازگشت"), MAIN_MENU_BACK_CALLBACK);

  const heading = `${mood.emoji} ${mood.labelFa}`;
  const html = buildRandomVerseRichHtml({
    couplet: pick.couplet,
    poetLabel: pick.poetLabel,
    heading,
  });
  try {
    await editOrSendRich(ctx, html, kb);
  } catch (e) {
    console.warn("rich mood beyt failed, falling back to plain", e);
    const plain =
      `<b>${escapeHtml(heading)}</b>\n\n${escapeHtml(pick.couplet[0])}` +
      (pick.couplet[1] ? `\n${escapeHtml(pick.couplet[1])}` : "") +
      `\n\nشاعر: «${escapeHtml(fullPoetName(pick.poetLabel))}»`;
    await editMessageOrReply(ctx, plain, { parse_mode: "HTML", reply_markup: kb });
  }
}

export async function selectAndRenderMood(
  ctx: Context,
  moodId: string
): Promise<void> {
  const mood = moodById(moodId);
  if (!mood) {
    await showMoodMenu(ctx);
    return;
  }
  await renderMoodBeyt(ctx, mood);
}
