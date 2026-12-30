import mongoose from "mongoose";

/**
 * Per-user favorites (❤️ علاقه‌مندی‌ها): poem / بیت تصادفی / فال حافظ.
 * Dedupe key is (userId, type, link, beytIndex) so the same ghazal saved
 * as a poem and as a fal are two entries, and different بیت‌ها of one poem
 * are distinct. Works from groups too — always keyed by the tapping user.
 */

type FavoriteType = "poem" | "beyt" | "fal";

type FavoriteItem = {
  id: string;
  userId: number;
  type: FavoriteType;
  link: string;
  title: string;
  poetLabel: string;
  beytIndex?: number;
  snippet?: string;
  createdAt?: Date;
};

const FavoriteSchema = new mongoose.Schema(
  {
    userId: { type: Number, required: true, index: true },
    type: { type: String, enum: ["poem", "beyt", "fal"], required: true },
    link: { type: String, required: true },
    title: { type: String, default: "" },
    poetLabel: { type: String, default: "" },
    beytIndex: { type: Number },
    snippet: { type: String },
    /** Dedupe key, unique per user (see favoriteKey). */
    key: { type: String, required: true },
  },
  { timestamps: true, collection: "favorites" }
);
FavoriteSchema.index({ userId: 1, key: 1 }, { unique: true });
FavoriteSchema.index({ userId: 1, createdAt: -1 });

const Favorite =
  mongoose.models.Favorite ?? mongoose.model("Favorite", FavoriteSchema);

/** Pure dedupe key: beyt entries include the couplet index, others don't. */
function favoriteKey(
  type: FavoriteType,
  link: string,
  beytIndex?: number | null
): string {
  const cleanLink = link.startsWith("/") ? link : `/${link}`;
  return type === "beyt"
    ? `beyt:${cleanLink}:${beytIndex ?? 0}`
    : `${type}:${cleanLink}`;
}

/** Pure toggle decision, unit-tested without Mongo. */
function nextFavoriteState(exists: boolean): "added" | "removed" {
  return exists ? "removed" : "added";
}

function toItem(doc: Record<string, unknown>): FavoriteItem {
  return {
    id: String(doc._id),
    userId: Number(doc.userId),
    type: doc.type as FavoriteType,
    link: String(doc.link),
    title: String(doc.title ?? ""),
    poetLabel: String(doc.poetLabel ?? ""),
    beytIndex:
      typeof doc.beytIndex === "number" ? doc.beytIndex : undefined,
    snippet: typeof doc.snippet === "string" ? doc.snippet : undefined,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt : undefined,
  };
}

async function isFavorite(
  userId: number | undefined,
  type: FavoriteType,
  link: string,
  beytIndex?: number | null
): Promise<boolean> {
  if (!userId) return false;
  const found = await Favorite.exists({
    userId,
    key: favoriteKey(type, link, beytIndex),
  });
  return Boolean(found);
}

/**
 * Toggle one favorite. Returns the new state; concurrent double-taps are
 * absorbed by the unique index (a duplicate-key insert reads as "added").
 */
async function toggleFavorite(input: {
  userId: number;
  type: FavoriteType;
  link: string;
  title: string;
  poetLabel: string;
  beytIndex?: number;
  snippet?: string;
}): Promise<"added" | "removed"> {
  const key = favoriteKey(input.type, input.link, input.beytIndex);
  const existing = await Favorite.findOne({ userId: input.userId, key })
    .select("_id")
    .lean();
  if (nextFavoriteState(Boolean(existing)) === "removed") {
    await Favorite.deleteOne({ userId: input.userId, key });
    return "removed";
  }
  try {
    await Favorite.create({ ...input, key });
  } catch (e) {
    const code = (e as { code?: number })?.code;
    if (code !== 11000) throw e; // already added by a racing tap
  }
  return "added";
}

async function listFavorites(
  userId: number,
  page: number,
  perPage = 10
): Promise<{ items: FavoriteItem[]; total: number; totalPages: number }> {
  const total = await Favorite.countDocuments({ userId });
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const docs = await Favorite.find({ userId })
    .sort({ createdAt: -1 })
    .skip(safePage * perPage)
    .limit(perPage)
    .lean<Record<string, unknown>[]>();
  return { items: docs.map(toItem), total, totalPages };
}

async function getFavorite(
  userId: number,
  id: string
): Promise<FavoriteItem | null> {
  if (!mongoose.isValidObjectId(id)) return null;
  const doc = await Favorite.findOne({ _id: id, userId }).lean<
    Record<string, unknown>
  >();
  return doc ? toItem(doc) : null;
}

async function removeFavorite(userId: number, id: string): Promise<boolean> {
  if (!mongoose.isValidObjectId(id)) return false;
  const res = await Favorite.deleteOne({ _id: id, userId });
  return res.deletedCount > 0;
}

export {
  Favorite,
  favoriteKey,
  getFavorite,
  isFavorite,
  listFavorites,
  nextFavoriteState,
  removeFavorite,
  toggleFavorite,
  type FavoriteItem,
  type FavoriteType,
};
