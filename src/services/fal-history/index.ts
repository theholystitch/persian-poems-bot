import mongoose from "mongoose";

/**
 * Per-person non-repeating fal (2026-12-30: «فال تکراری هم نده
 * به شخص»). Every fal a person receives is recorded in `fal_history`;
 * random picks exclude ghazals already seen in the current cycle.
 * When all 495 are exhausted the cycle resets — the most recent ghazal
 * stays excluded for the first pick of the new cycle so there is never
 * an immediate repeat across the boundary.
 *
 * Identity key: private chats + inline use the user (`user:<id>`);
 * groups use the chat (`chat:<id>`) so a group shares one history.
 * Daily fal is per recipient (`user:<id>`).
 */

const FAL_GHAZAL_COUNT = 495;

const FalHistorySchema = new mongoose.Schema(
  {
    /** `user:<telegramId>` or `chat:<chatId>` — the history owner. */
    key: { type: String, required: true, index: true },
    userId: { type: Number },
    chatId: { type: Number },
    ghazalNumber: { type: Number, required: true },
    /** bot | daily_fal | yalda | inline_offer | inline_chosen | seed_* */
    source: { type: String, required: true },
    /** Reset generation; picks exclude the current cycle's ghazals. */
    cycle: { type: Number, default: 0 },
    at: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: "fal_history" }
);
FalHistorySchema.index({ key: 1, cycle: 1, at: -1 });

const FalHistory =
  mongoose.models.FalHistory ??
  mongoose.model("FalHistory", FalHistorySchema);

export type FalKey = { key: string; userId?: number; chatId?: number };

function falKeyForUser(userId: number): FalKey {
  return { key: `user:${userId}`, userId };
}

function falKeyForChat(chatId: number): FalKey {
  return { key: `chat:${chatId}`, chatId };
}

/** Groups share one fal history per chat; private/inline is per person. */
function falKeyForContext(ctx: {
  from?: { id: number } | null;
  chat?: { id: number; type: string } | null;
}): FalKey | null {
  const chatType = ctx.chat?.type;
  if (
    ctx.chat &&
    (chatType === "group" || chatType === "supergroup" || chatType === "channel")
  ) {
    return falKeyForChat(ctx.chat.id);
  }
  if (ctx.from) return falKeyForUser(ctx.from.id);
  if (ctx.chat) return falKeyForChat(ctx.chat.id);
  return null;
}

/**
 * Pure pick: unseen ghazal from `prefer` first (e.g. cached-card set for
 * inline photo), else any unseen of 1..495. When the pool is exhausted,
 * `reset: true` and the pick excludes only `last` (no immediate repeat).
 */
function pickFalFromSeen(opts: {
  seen: ReadonlySet<number>;
  last?: number | null;
  prefer?: readonly number[];
  rng?: () => number;
}): { ghazalNumber: number; reset: boolean } {
  const rng = opts.rng ?? Math.random;
  const pickFrom = (pool: number[]) =>
    pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
  const preferred = (opts.prefer ?? []).filter(
    (n) => n >= 1 && n <= FAL_GHAZAL_COUNT && !opts.seen.has(n)
  );
  if (preferred.length > 0) {
    return { ghazalNumber: pickFrom(preferred), reset: false };
  }
  const unseen: number[] = [];
  for (let n = 1; n <= FAL_GHAZAL_COUNT; n++) {
    if (!opts.seen.has(n)) unseen.push(n);
  }
  if (unseen.length > 0) {
    return { ghazalNumber: pickFrom(unseen), reset: false };
  }
  // Cycle exhausted: start over, keeping only the last ghazal out.
  const fresh: number[] = [];
  for (let n = 1; n <= FAL_GHAZAL_COUNT; n++) {
    if (n !== opts.last) fresh.push(n);
  }
  return { ghazalNumber: pickFrom(fresh), reset: true };
}

type FalHistoryRow = {
  ghazalNumber: number;
  cycle?: number;
  at?: Date;
  createdAt?: Date;
};

async function currentCycleState(
  key: string
): Promise<{ cycle: number; seen: Set<number>; last: number | null }> {
  const rows = await FalHistory.find({ key })
    .sort({ at: -1, createdAt: -1 })
    .select("ghazalNumber cycle at createdAt")
    .lean<FalHistoryRow[]>();
  if (rows.length === 0) return { cycle: 0, seen: new Set(), last: null };
  const cycle = Math.max(...rows.map((r) => r.cycle ?? 0));
  const seen = new Set(
    rows.filter((r) => (r.cycle ?? 0) === cycle).map((r) => r.ghazalNumber)
  );
  return { cycle, seen, last: rows[0].ghazalNumber };
}

/** In-process per-key lock so double-taps cannot draw the same ghazal. */
const keyLocks = new Map<string, Promise<unknown>>();
function withKeyLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = keyLocks.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  keyLocks.set(
    key,
    run.catch(() => undefined)
  );
  return run;
}

/**
 * Pick (without recording) the next unseen ghazal for this key.
 * Returns the cycle the pick belongs to — pass it to recordFal.
 */
async function pickFalForKey(
  falKey: FalKey,
  opts?: { prefer?: readonly number[]; rng?: () => number }
): Promise<{ ghazalNumber: number; cycle: number; reset: boolean }> {
  try {
    const { cycle, seen, last } = await currentCycleState(falKey.key);
    const picked = pickFalFromSeen({
      seen,
      last,
      prefer: opts?.prefer,
      rng: opts?.rng,
    });
    return {
      ghazalNumber: picked.ghazalNumber,
      cycle: picked.reset ? cycle + 1 : cycle,
      reset: picked.reset,
    };
  } catch (e) {
    // History must never break the fal itself: fall back to plain random.
    console.warn("fal history pick failed; plain random", e);
    return {
      ghazalNumber: 1 + Math.floor(Math.random() * FAL_GHAZAL_COUNT),
      cycle: 0,
      reset: false,
    };
  }
}

async function recordFal(
  falKey: FalKey,
  ghazalNumber: number,
  source: string,
  cycle?: number
): Promise<void> {
  try {
    const resolvedCycle =
      cycle ?? (await currentCycleState(falKey.key)).cycle;
    await FalHistory.create({
      key: falKey.key,
      userId: falKey.userId,
      chatId: falKey.chatId,
      ghazalNumber,
      source,
      cycle: resolvedCycle,
      at: new Date(),
    });
  } catch (e) {
    console.warn("fal history record failed", e);
  }
}

/** Pick + record atomically (per key) — the normal in-bot/inline path. */
async function pickAndRecordFal(
  falKey: FalKey,
  source: string,
  opts?: { prefer?: readonly number[]; rng?: () => number }
): Promise<number> {
  return withKeyLock(falKey.key, async () => {
    const picked = await pickFalForKey(falKey, opts);
    await recordFal(falKey, picked.ghazalNumber, source, picked.cycle);
    return picked.ghazalNumber;
  });
}

/**
 * One-time seed from analytics events that carry a ghazal number, so
 * fal already received before this feature are not repeated right away.
 * Idempotent: upserts keyed by (key, ghazal, source, at). Simulation
 * events (tiny telegram ids) are skipped.
 */
async function seedFalHistoryFromAnalytics(): Promise<number> {
  try {
    const events = mongoose.connection.collection("analytics_events");
    const rows = await events
      .find({
        telegramId: { $gt: 100000 },
        $or: [
          { event: "fal_interpretation_view", "meta.ghazal": { $exists: true } },
          { event: "image_card", "meta.ghazalNumber": { $exists: true } },
          { event: "chosen_inline_result", "meta.ghazalNumber": { $exists: true } },
        ],
      })
      .project({ telegramId: 1, event: 1, meta: 1, createdAt: 1 })
      .toArray();
    let seeded = 0;
    for (const row of rows) {
      const n = Number(row.meta?.ghazal ?? row.meta?.ghazalNumber);
      if (!Number.isInteger(n) || n < 1 || n > FAL_GHAZAL_COUNT) continue;
      const falKey = falKeyForUser(Number(row.telegramId));
      const source = `seed_${String(row.event)}`;
      const at = row.createdAt instanceof Date ? row.createdAt : new Date();
      const res = await FalHistory.updateOne(
        { key: falKey.key, ghazalNumber: n, source, at },
        {
          $setOnInsert: {
            key: falKey.key,
            userId: falKey.userId,
            ghazalNumber: n,
            source,
            cycle: 0,
            at,
          },
        },
        { upsert: true }
      );
      if (res.upsertedCount > 0) seeded++;
    }
    if (seeded > 0) {
      console.log(`fal history: seeded ${seeded} past fal(s) from analytics`);
    }
    return seeded;
  } catch (e) {
    console.warn("fal history seed failed", e);
    return 0;
  }
}

export {
  FAL_GHAZAL_COUNT,
  FalHistory,
  falKeyForChat,
  falKeyForContext,
  falKeyForUser,
  pickAndRecordFal,
  pickFalForKey,
  pickFalFromSeen,
  recordFal,
  seedFalHistoryFromAnalytics,
};
