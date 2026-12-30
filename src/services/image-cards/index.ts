import mongoose from "mongoose";

/**
 * Rendered poem-card cache: Telegram file_id per (poem/beyt/fal + theme),
 * so the same card is never rendered twice. Key includes a layout version
 * so design changes naturally miss the old cache.
 */

const ImageCardCacheSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    fileId: { type: String, required: true },
  },
  { timestamps: true, collection: "image_card_cache" }
);

const ImageCardCache =
  mongoose.models.ImageCardCache ??
  mongoose.model("ImageCardCache", ImageCardCacheSchema);

/** Pure cache key (layout version bump invalidates old renders). */
function cardCacheKey(opts: {
  type: string;
  link: string;
  beytIndex?: number | null;
  theme: string;
  version?: number;
}): string {
  return [
    `v${opts.version ?? 1}`,
    opts.type,
    opts.link,
    opts.type === "beyt" ? String(opts.beytIndex ?? 0) : "-",
    opts.theme,
  ].join("|");
}

async function getCachedCardFileId(key: string): Promise<string | null> {
  try {
    const doc = await ImageCardCache.findOne({ key })
      .select("fileId")
      .lean<{ fileId: string }>();
    return doc?.fileId ?? null;
  } catch (e) {
    console.warn("image card cache read failed", e);
    return null;
  }
}

/** Pure: ghazal number from a fal card cache key at a given version/theme. */
function falNumberFromCardCacheKey(
  key: string,
  version: number,
  theme: string
): number | null {
  const m = key.match(
    new RegExp(`^v${version}\\|fal\\|/hafez/ghazal/sh(\\d{1,3})\\|-\\|${theme}$`)
  );
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 495 ? n : null;
}

/**
 * Ghazal numbers whose fal card file_id is already cached. Inline photo
 * results need an existing file_id (or a public photo_url we don't have):
 * a bot cannot upload a photo without sending it to some chat, so inline
 * fal picks from this set when non-empty and the set grows every time a
 * user taps 🖼 کارت تصویری in the bot.
 */
async function listCachedFalCardNumbers(
  version: number,
  theme: string
): Promise<number[]> {
  try {
    const docs = await ImageCardCache.find({
      key: new RegExp(`^v${version}\\|fal\\|`),
    })
      .select("key")
      .lean<{ key: string }[]>();
    const numbers = docs
      .map((d) => falNumberFromCardCacheKey(d.key, version, theme))
      .filter((n): n is number => n != null);
    return [...new Set(numbers)];
  } catch (e) {
    console.warn("image card cache list failed", e);
    return [];
  }
}

async function saveCachedCardFileId(
  key: string,
  fileId: string
): Promise<void> {
  try {
    await ImageCardCache.findOneAndUpdate(
      { key },
      { $set: { fileId } },
      { upsert: true }
    );
  } catch (e) {
    console.warn("image card cache write failed", e);
  }
}

export {
  ImageCardCache,
  cardCacheKey,
  falNumberFromCardCacheKey,
  getCachedCardFileId,
  listCachedFalCardNumbers,
  saveCachedCardFileId,
};
