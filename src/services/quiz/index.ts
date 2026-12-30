import mongoose from "mongoose";
import { POET_POOL } from "../../shared/poet-pool";

/**
 * بازی حدس شاعر: one بیت, four poet options. Sessions live in Mongo
 * (quiz_sessions, 1-day TTL) so the answer callback is stateless; in a
 * group the first answer locks the question. Scores are per (chat, user)
 * so each group has its own leaderboard; private chat = the user's own.
 */

/** Names that would give the answer away if they appear inside the بیت. */
const TAKHALLOS_NAMES: Record<string, string[]> = {
  hafez: ["حافظ"],
  khayyam: ["خیام"],
  moulavi: ["مولانا", "جلال‌الدین", "جلال الدین", "شمس تبریزی"],
  saadi: ["سعدی"],
  ferdousi: ["فردوسی"],
  nezami: ["نظامی"],
  attar: ["عطار"],
  roodaki: ["رودکی"],
  babataher: ["باباطاهر", "بابا طاهر"],
  vahshi: ["وحشی"],
};

const ALL_GIVEAWAY_NAMES = Object.values(TAKHALLOS_NAMES).flat();

/** Normalize Arabic ي/ك, ZWNJ and diacritics so name matching is reliable. */
function normalizeFa(text: string): string {
  return text
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/‌/g, " ")
    .replace(/[ً-ٰٟ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when the بیت names its own poet (تخلص) — or any pool poet. */
function containsTakhallos(couplet: readonly string[], author?: string): boolean {
  const text = normalizeFa(couplet.join(" "));
  const names = author
    ? [...(TAKHALLOS_NAMES[author] ?? []), ...ALL_GIVEAWAY_NAMES]
    : ALL_GIVEAWAY_NAMES;
  return [...new Set(names)].some((name) =>
    text.includes(normalizeFa(name))
  );
}

/**
 * A quiz-worthy بیت: both مصراع‌ها present, readable length, no giveaway
 * name, and not a section-title-like line (long prose headings from
 * Ganjoor, e.g. Masnavi حکایت titles, have no verse shape).
 */
function isSuitableQuizCouplet(
  couplet: readonly [string, string],
  author?: string
): boolean {
  const [m1, m2] = couplet.map((l) => l.trim());
  if (!m1 || !m2) return false;
  if (m1.length < 10 || m2.length < 10) return false;
  if (m1.length > 72 || m2.length > 72) return false;
  if (/^(بخش|حکایت|داستان|فصل)\s/.test(m1)) return false;
  if (containsTakhallos(couplet, author)) return false;
  return true;
}

/** Correct poet + 3 distinct others, shuffled. `rng` injectable for tests. */
function buildQuizOptions(
  correctAuthor: string,
  rng: () => number = Math.random
): string[] {
  const others = POET_POOL.map((p) => p.author).filter(
    (a) => a !== correctAuthor
  );
  // Fisher-Yates with the injected rng, then take 3.
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  const options = [correctAuthor, ...others.slice(0, 3)];
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return options;
}

/** Pure score transition (streak resets on a wrong answer). */
function applyAnswerToScore(
  score: { correct: number; total: number; streak: number; bestStreak: number },
  wasCorrect: boolean
): { correct: number; total: number; streak: number; bestStreak: number } {
  const streak = wasCorrect ? score.streak + 1 : 0;
  return {
    correct: score.correct + (wasCorrect ? 1 : 0),
    total: score.total + 1,
    streak,
    bestStreak: Math.max(score.bestStreak, streak),
  };
}

const QuizSessionSchema = new mongoose.Schema(
  {
    chatId: { type: Number, required: true, index: true },
    correctAuthor: { type: String, required: true },
    options: { type: [String], required: true },
    couplet: { type: [String], required: true },
    link: { type: String, required: true },
    title: { type: String, default: "" },
    poetLabel: { type: String, default: "" },
    roundId: { type: String, index: true },
    questionNumber: { type: Number, default: 1 },
    answeredBy: { type: Number },
    answeredByName: { type: String },
    answeredCorrect: { type: Boolean },
    createdAt: { type: Date, default: Date.now, expires: 24 * 3600 },
  },
  { collection: "quiz_sessions" }
);

const QuizScoreSchema = new mongoose.Schema(
  {
    chatId: { type: Number, required: true, index: true },
    userId: { type: Number, required: true },
    name: { type: String, default: "" },
    correct: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    streak: { type: Number, default: 0 },
    bestStreak: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "quiz_scores" }
);
QuizScoreSchema.index({ chatId: 1, userId: 1 }, { unique: true });

const QuizSession =
  mongoose.models.QuizSession ??
  mongoose.model("QuizSession", QuizSessionSchema);
const QuizScore =
  mongoose.models.QuizScore ?? mongoose.model("QuizScore", QuizScoreSchema);

type QuizSessionDoc = {
  id: string;
  chatId: number;
  correctAuthor: string;
  options: string[];
  couplet: [string, string];
  link: string;
  title: string;
  poetLabel: string;
  roundId?: string;
  questionNumber: number;
  answeredBy?: number;
  answeredByName?: string;
  answeredCorrect?: boolean;
};

async function createQuizSession(input: {
  chatId: number;
  correctAuthor: string;
  options: string[];
  couplet: [string, string];
  link: string;
  title: string;
  poetLabel: string;
  roundId?: string;
  questionNumber?: number;
}): Promise<string> {
  const doc = await QuizSession.create(input);
  return String(doc._id);
}

/**
 * Atomically lock the question for the first answerer.
 * Returns the session when this caller won the lock, or null when it was
 * already answered / expired.
 */
async function lockQuizAnswer(
  sessionId: string,
  userId: number,
  userName: string,
  chosenAuthor: string
): Promise<QuizSessionDoc | null> {
  if (!mongoose.isValidObjectId(sessionId)) return null;
  const existing = await QuizSession.findById(sessionId)
    .select("correctAuthor")
    .lean<{ correctAuthor: string }>();
  if (!existing) return null;
  const doc = await QuizSession.findOneAndUpdate(
    { _id: sessionId, answeredBy: { $exists: false } },
    {
      $set: {
        answeredBy: userId,
        answeredByName: userName,
        answeredCorrect: chosenAuthor === existing.correctAuthor,
      },
    },
    { returnDocument: "after" }
  ).lean<Record<string, unknown>>();
  if (!doc) return null;
  const couplet = (doc.couplet as string[]) ?? [];
  return {
    id: String(doc._id),
    chatId: Number(doc.chatId),
    correctAuthor: String(doc.correctAuthor),
    options: (doc.options as string[]) ?? [],
    couplet: [couplet[0] ?? "", couplet[1] ?? ""],
    link: String(doc.link),
    title: String(doc.title ?? ""),
    poetLabel: String(doc.poetLabel ?? ""),
    roundId: doc.roundId ? String(doc.roundId) : undefined,
    questionNumber: Number(doc.questionNumber ?? 1),
    answeredBy: Number(doc.answeredBy),
    answeredByName: String(doc.answeredByName ?? ""),
    answeredCorrect: Boolean(doc.answeredCorrect),
  };
}

type QuizScoreDoc = {
  userId: number;
  name: string;
  correct: number;
  total: number;
  streak: number;
  bestStreak: number;
};

async function recordQuizAnswer(opts: {
  chatId: number;
  userId: number;
  name: string;
  wasCorrect: boolean;
}): Promise<QuizScoreDoc> {
  const current = await QuizScore.findOne({
    chatId: opts.chatId,
    userId: opts.userId,
  }).lean<QuizScoreDoc>();
  const next = applyAnswerToScore(
    current ?? { correct: 0, total: 0, streak: 0, bestStreak: 0 },
    opts.wasCorrect
  );
  await QuizScore.findOneAndUpdate(
    { chatId: opts.chatId, userId: opts.userId },
    { $set: { name: opts.name, ...next } },
    { upsert: true }
  );
  return { userId: opts.userId, name: opts.name, ...next };
}

async function quizLeaderboard(
  chatId: number,
  limit = 10
): Promise<QuizScoreDoc[]> {
  return QuizScore.find({ chatId, total: { $gt: 0 } })
    .sort({ correct: -1, total: 1, bestStreak: -1 })
    .limit(limit)
    .lean<QuizScoreDoc[]>();
}

/* ------------------------------------------------------------------ */
/* دور پنج‌سؤالی: هر بازی = ۵ سؤال، بعد خلاصهٔ دور                      */
/* ------------------------------------------------------------------ */

const QUIZ_ROUND_QUESTIONS = 5;

type QuizRoundParticipant = {
  userId: number;
  name: string;
  correct: number;
  answered: number;
};

type QuizRoundDoc = {
  id: string;
  chatId: number;
  startedBy: number;
  isGroup: boolean;
  status: "active" | "finished" | "abandoned";
  /** Results in question order (true = correct), for progress dots. */
  results: boolean[];
  participants: QuizRoundParticipant[];
};

/** Progress dots: ✅/❌ answered, ◉ current, ○ upcoming. */
function quizProgressDots(
  results: readonly boolean[],
  currentQuestion: number,
  total: number = QUIZ_ROUND_QUESTIONS
): string {
  const dots: string[] = [];
  for (let q = 1; q <= total; q++) {
    if (q <= results.length) dots.push(results[q - 1] ? "✅" : "❌");
    else if (q === currentQuestion) dots.push("◉");
    else dots.push("○");
  }
  return dots.join(" ");
}

/** Encouraging line for a finished round, by correct answers (0..5). */
function quizRoundVerdict(correct: number, total: number = QUIZ_ROUND_QUESTIONS): string {
  if (correct >= total) return "🏆 بی‌نقص! هر پنج شاعر را شناختی؛ استاد ادبیاتی!";
  if (correct === total - 1) return "🌟 آفرین! فقط یکی از دستت در رفت.";
  if (correct >= Math.ceil(total / 2)) return "👏 خوب بود! نیمی بیشتر را درست گفتی.";
  if (correct >= 1) return "🌿 بد نبود؛ دور بعدی بهتر می‌شود.";
  return "🍃 این دور سخت بود؛ یک دور تازه بزن و جبران کن!";
}

/** Round ranking: most correct first, then fewest answers, then name. */
function rankRoundParticipants(
  participants: readonly QuizRoundParticipant[]
): QuizRoundParticipant[] {
  return [...participants].sort(
    (a, b) =>
      b.correct - a.correct ||
      a.answered - b.answered ||
      a.name.localeCompare(b.name, "fa")
  );
}

/** Pure participant update after one locked answer. */
function applyRoundAnswer(
  participants: readonly QuizRoundParticipant[],
  userId: number,
  name: string,
  wasCorrect: boolean
): QuizRoundParticipant[] {
  const next = participants.map((p) => ({ ...p }));
  const existing = next.find((p) => p.userId === userId);
  if (existing) {
    existing.name = name || existing.name;
    existing.answered += 1;
    if (wasCorrect) existing.correct += 1;
  } else {
    next.push({ userId, name, correct: wasCorrect ? 1 : 0, answered: 1 });
  }
  return next;
}

const QuizRoundSchema = new mongoose.Schema(
  {
    chatId: { type: Number, required: true, index: true },
    startedBy: { type: Number, required: true },
    isGroup: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["active", "finished", "abandoned"],
      default: "active",
      index: true,
    },
    results: { type: [Boolean], default: [] },
    participants: {
      type: [
        new mongoose.Schema(
          {
            userId: { type: Number, required: true },
            name: { type: String, default: "" },
            correct: { type: Number, default: 0 },
            answered: { type: Number, default: 0 },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    createdAt: { type: Date, default: Date.now, expires: 24 * 3600 },
  },
  { collection: "quiz_rounds" }
);

const QuizRound =
  mongoose.models.QuizRound ?? mongoose.model("QuizRound", QuizRoundSchema);

function toRoundDoc(doc: Record<string, unknown>): QuizRoundDoc {
  return {
    id: String(doc._id),
    chatId: Number(doc.chatId),
    startedBy: Number(doc.startedBy),
    isGroup: Boolean(doc.isGroup),
    status: (doc.status as QuizRoundDoc["status"]) ?? "active",
    results: ((doc.results as boolean[]) ?? []).map(Boolean),
    participants: ((doc.participants as QuizRoundParticipant[]) ?? []).map(
      (p) => ({
        userId: Number(p.userId),
        name: String(p.name ?? ""),
        correct: Number(p.correct ?? 0),
        answered: Number(p.answered ?? 0),
      })
    ),
  };
}

/** Start a fresh 5-question round; any active round in the chat ends. */
async function createQuizRound(opts: {
  chatId: number;
  startedBy: number;
  isGroup: boolean;
}): Promise<QuizRoundDoc> {
  await QuizRound.updateMany(
    { chatId: opts.chatId, status: "active" },
    { $set: { status: "abandoned" } }
  );
  const doc = await QuizRound.create(opts);
  return toRoundDoc(doc.toObject() as Record<string, unknown>);
}

async function getQuizRound(roundId: string): Promise<QuizRoundDoc | null> {
  if (!mongoose.isValidObjectId(roundId)) return null;
  const doc = await QuizRound.findById(roundId).lean<Record<string, unknown>>();
  return doc ? toRoundDoc(doc) : null;
}

/**
 * Record one locked answer into the round. Returns the updated round,
 * or null when the round is gone / no longer active / already full.
 * The 5th answer finishes the round.
 */
async function recordRoundAnswer(opts: {
  roundId: string;
  userId: number;
  name: string;
  wasCorrect: boolean;
}): Promise<QuizRoundDoc | null> {
  const round = await getQuizRound(opts.roundId);
  if (!round || round.status !== "active") return null;
  if (round.results.length >= QUIZ_ROUND_QUESTIONS) return null;
  const results = [...round.results, opts.wasCorrect];
  const participants = applyRoundAnswer(
    round.participants,
    opts.userId,
    opts.name,
    opts.wasCorrect
  );
  const status =
    results.length >= QUIZ_ROUND_QUESTIONS ? "finished" : "active";
  const doc = await QuizRound.findOneAndUpdate(
    { _id: opts.roundId, status: "active" },
    { $set: { results, participants, status } },
    { returnDocument: "after" }
  ).lean<Record<string, unknown>>();
  return doc ? toRoundDoc(doc) : null;
}

/** «بازگشت» mid-round abandons it. */
async function abandonQuizRound(roundId: string): Promise<void> {
  if (!mongoose.isValidObjectId(roundId)) return;
  await QuizRound.updateOne(
    { _id: roundId, status: "active" },
    { $set: { status: "abandoned" } }
  );
}

/** /start abandons any active round in the chat (never resume quiz). */
async function abandonActiveQuizRoundsForChat(chatId: number): Promise<void> {
  await QuizRound.updateMany(
    { chatId, status: "active" },
    { $set: { status: "abandoned" } }
  );
}

export {
  QUIZ_ROUND_QUESTIONS,
  abandonActiveQuizRoundsForChat,
  QuizRound,
  QuizScore,
  QuizSession,
  abandonQuizRound,
  applyRoundAnswer,
  applyAnswerToScore,
  buildQuizOptions,
  containsTakhallos,
  createQuizSession,
  isSuitableQuizCouplet,
  lockQuizAnswer,
  normalizeFa,
  createQuizRound,
  getQuizRound,
  quizLeaderboard,
  quizProgressDots,
  quizRoundVerdict,
  rankRoundParticipants,
  recordQuizAnswer,
  recordRoundAnswer,
  type QuizRoundDoc,
  type QuizRoundParticipant,
  type QuizScoreDoc,
  type QuizSessionDoc,
};
