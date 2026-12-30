import type { PoemRef } from "../services/users/poems";
import { POET_POOL, type PoetPoolEntry } from "./poet-pool";
import { fetchPoemFromIndexWithPicker } from "./poet-fetch";
import { buildPoemDelivery } from "./send-poem-message";
import { MAIN_MENU_BACK_CALLBACK } from "./main-menu-keyboard";

const RANDOM_POEM_BACK_CALLBACK = MAIN_MENU_BACK_CALLBACK;

type PickedPoem = { chunks: string[]; poem: PoemRef; poemText: string };

const EXCERPT_MAX = 280;

/** First two بیت (مصراع‌ها joined with /), for share captions. */
function firstVerse(poemText: string): string | undefined {
  const lines = poemText
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return undefined;
  const couplets: string[] = [];
  for (let i = 0; i < Math.min(lines.length, 4); i += 2) {
    couplets.push(lines.slice(i, i + 2).join(" / "));
  }
  const verse = couplets.join("\n");
  return verse.length > EXCERPT_MAX ? `${verse.slice(0, EXCERPT_MAX - 1)}…` : verse;
}

/** One random poem from one pool entry (random index path, random poem). Chunks are Telegram-safe; poemText feeds the rich table. */
async function pickRandomPoemForEntry(
  entry: PoetPoolEntry
): Promise<PickedPoem | null> {
  const indexPath =
    entry.indexPaths[Math.floor(Math.random() * entry.indexPaths.length)];
  if (!indexPath) return null;

  const picked = await fetchPoemFromIndexWithPicker(
    entry.author,
    indexPath,
    (len) => Math.floor(Math.random() * len)
  );
  if (!picked) return null;

  const { chunks } = buildPoemDelivery({
    poetLabel: entry.labelFa,
    title: picked.title,
    link: picked.link,
    poemText: picked.poemText,
    useChunkSplit: entry.useChunkSplit,
  });
  const poem: PoemRef = {
    link: picked.link,
    title: picked.title,
    poetLabel: entry.labelFa,
    excerpt: firstVerse(picked.poemText),
  };
  return { chunks, poem, poemText: picked.poemText };
}

/** Random poem for one poet id (`PoetPoolEntry.author`), with retries. */
async function pickRandomPoemForPoet(author: string): Promise<PickedPoem | null> {
  const entry = POET_POOL.find((p) => p.author === author);
  if (!entry) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const picked = await pickRandomPoemForEntry(entry);
      if (picked) return picked;
    } catch (e) {
      console.error("random poem attempt failed", author, e);
    }
  }
  return null;
}

/**
 * One random poem from {@link POET_POOL} (all poets). Chunks are Telegram-safe.
 */
async function pickRandomPoemFromPool(): Promise<PickedPoem | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const entry = POET_POOL[Math.floor(Math.random() * POET_POOL.length)];
      if (!entry) continue;
      const picked = await pickRandomPoemForEntry(entry);
      if (picked) return picked;
    } catch (e) {
      console.error("random poem attempt failed", e);
    }
  }
  return null;
}

export {
  firstVerse,
  pickRandomPoemForPoet,
  pickRandomPoemFromPool,
  RANDOM_POEM_BACK_CALLBACK,
};
