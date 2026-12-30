import { Context, InlineKeyboard } from "grammy";
import { saveAnalyticsEvent } from "../services/analytics";
import {
  QUIZ_ROUND_QUESTIONS,
  abandonActiveQuizRoundsForChat,
  abandonQuizRound,
  buildQuizOptions,
  createQuizRound,
  createQuizSession,
  getQuizRound,
  isSuitableQuizCouplet,
  lockQuizAnswer,
  quizLeaderboard,
  quizProgressDots,
  quizRoundVerdict,
  rankRoundParticipants,
  recordQuizAnswer,
  recordRoundAnswer,
  type QuizRoundDoc,
} from "../services/quiz";
import PersianPoemsTelegramBot from "../services/telegram-bot";
import { dangerLabel, primaryLabel, successLabel } from "./button-style";
import { createPoetListFa } from "./commands";
import { MAIN_MENU_BACK_CALLBACK } from "./main-menu-keyboard";
import { fullPoetName, POET_POOL } from "./poet-pool";
import { pickRandomPoemFromPool } from "./random-poem";
import { escapeHtml, faNumber, pairVerses, verseLines } from "./rich-message";
import { editMessageOrReply } from "./menu-delivery";

/**
 * بازی حدس شاعر 🎮: هر دور ۵ سؤال. A random بیت (تخلص-filtered so the
 * poet's own name never appears in it) with four colored poet options.
 * Private: the round is the user's. Group: the round belongs to the
 * chat, first answer per question locks, round ranking at the end.
 * «بازگشت» mid-round abandons the round.
 */

const QUIZ_START_CALLBACK = "quiz_start";
/** Legacy «سؤال بعدی» on old messages starts a fresh round. */
const QUIZ_NEXT_CALLBACK = "quiz_next";
const QUIZ_BOARD_CALLBACK = "quiz_board";

function poetLabel(author: string): string {
  return POET_POOL.find((p) => p.author === author)?.labelFa ?? author;
}

function isGroup(ctx: Context): boolean {
  const type = ctx.chat?.type ?? ctx.callbackQuery?.message?.chat.type;
  return type === "group" || type === "supergroup";
}

function chatIdOf(ctx: Context): number | undefined {
  return ctx.chat?.id ?? ctx.callbackQuery?.message?.chat.id;
}

async function pickQuizQuestion(): Promise<{
  author: string;
  couplet: [string, string];
  link: string;
  title: string;
  poetLabel: string;
} | null> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const picked = await pickRandomPoemFromPool();
    if (!picked) continue;
    const author = picked.poem.link.replace(/^\//, "").split("/")[0] ?? "";
    if (!POET_POOL.some((p) => p.author === author)) continue;
    const suitable = pairVerses(verseLines(picked.poemText)).filter((row) =>
      isSuitableQuizCouplet(row, author)
    );
    if (suitable.length === 0) continue;
    const couplet = suitable[Math.floor(Math.random() * suitable.length)];
    return {
      author,
      couplet,
      link: picked.poem.link,
      title: picked.poem.title,
      poetLabel: picked.poem.poetLabel,
    };
  }
  return null;
}

async function editOrReply(
  ctx: Context,
  text: string,
  kb: InlineKeyboard
): Promise<void> {
  await editMessageOrReply(ctx, text, { parse_mode: "HTML", reply_markup: kb });
}

/** Round score so far, for the question header. */
function roundScoreLine(round: QuizRoundDoc, userId?: number): string {
  const dots = quizProgressDots(round.results, round.results.length + 1);
  if (round.isGroup) {
    const ranked = rankRoundParticipants(round.participants);
    const scores = ranked
      .map((p) => `${escapeHtml(p.name || "بازیکن")}: ${faNumber(p.correct)}`)
      .join(" · ");
    return dots + (scores ? `\nامتیاز این دور: ${scores}` : "");
  }
  const mine = round.participants.find((p) => p.userId === userId);
  return (
    dots +
    `\nامتیاز این دور: ${faNumber(mine?.correct ?? 0)} از ${faNumber(round.results.length)}`
  );
}

async function askQuestion(
  ctx: Context,
  round: QuizRoundDoc
): Promise<void> {
  const questionNumber = round.results.length + 1;
  const question = await pickQuizQuestion();
  if (!question) {
    const err = "متأسفانه سؤال بازی آماده نشد. لطفاً دوباره تلاش کنید. 🌿";
    const kb = new InlineKeyboard()
      .text(successLabel("🎮 دور تازه"), QUIZ_START_CALLBACK)
      .row()
      .text(dangerLabel("بازگشت"), MAIN_MENU_BACK_CALLBACK);
    await editOrReply(ctx, err, kb);
    return;
  }
  const options = buildQuizOptions(question.author);
  const sessionId = await createQuizSession({
    chatId: round.chatId,
    correctAuthor: question.author,
    options,
    couplet: question.couplet,
    link: question.link,
    title: question.title,
    poetLabel: question.poetLabel,
    roundId: round.id,
    questionNumber,
  });
  saveAnalyticsEvent(ctx, "quiz_question", {
    poet: question.author,
    question: questionNumber,
  });

  const kb = new InlineKeyboard();
  options.forEach((author, i) => {
    kb.text(
      primaryLabel(fullPoetName(poetLabel(author))),
      `qz:${sessionId}:${author}`
    );
    if (i % 2 === 1) kb.row();
  });
  kb.text(dangerLabel("بازگشت"), `quiz_quit:${round.id}`);

  const text =
    `🎮 <b>بازی حدس شاعر</b> — سؤال ${faNumber(questionNumber)} از ${faNumber(QUIZ_ROUND_QUESTIONS)}\n` +
    `${roundScoreLine(round, ctx.from?.id)}\n\n` +
    `${escapeHtml(question.couplet[0])}\n${escapeHtml(question.couplet[1])}\n\n` +
    `این بیت از کدام شاعر است؟` +
    (round.isGroup ? "\n<i>اولین پاسخ، پاسخ نهایی گروه است!</i>" : "");
  await editOrReply(ctx, text, kb);
}

/** Start a fresh 5-question round (/quiz, menu button, «دور تازه»). */
async function startQuiz(ctx: Context): Promise<void> {
  const chatId = chatIdOf(ctx);
  const userId = ctx.from?.id;
  if (chatId === undefined || !userId) return;
  const round = await createQuizRound({
    chatId,
    startedBy: userId,
    isGroup: isGroup(ctx),
  });
  saveAnalyticsEvent(ctx, "quiz_start", { group: round.isGroup });
  await askQuestion(ctx, round);
}

async function nextQuestion(
  ctx: Context,
  roundId: string,
  expectedQuestion: number
): Promise<void> {
  const round = await getQuizRound(roundId);
  if (
    !round ||
    round.status !== "active" ||
    round.results.length + 1 !== expectedQuestion ||
    expectedQuestion > QUIZ_ROUND_QUESTIONS
  ) {
    await ctx.answerCallbackQuery({
      text: "این دور تمام شده؛ یک دور تازه شروع کن. 🎮",
    });
    return;
  }
  await ctx.answerCallbackQuery();
  await askQuestion(ctx, round);
}

async function answerQuiz(
  ctx: Context,
  sessionId: string,
  chosenAuthor: string
): Promise<void> {
  const userId = ctx.from?.id;
  const chatId = chatIdOf(ctx);
  if (!userId || chatId === undefined) return;
  const name =
    [ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(" ") ||
    ctx.from?.username ||
    "بازیکن";
  const session = await lockQuizAnswer(sessionId, userId, name, chosenAuthor);
  if (!session) {
    await ctx.answerCallbackQuery({
      text: "این سؤال قبلاً پاسخ داده شده یا منقضی شده است. 🎮",
    });
    return;
  }
  const wasCorrect = Boolean(session.answeredCorrect);
  const score = await recordQuizAnswer({ chatId, userId, name, wasCorrect });
  saveAnalyticsEvent(ctx, "quiz_answer", {
    poet: session.correctAuthor,
    correct: wasCorrect,
    question: session.questionNumber,
  });
  await ctx.answerCallbackQuery({
    text: wasCorrect ? "✅ آفرین! درست بود." : "❌ نشد!",
  });

  const group = isGroup(ctx);
  const verdict = wasCorrect
    ? `✅ <b>آفرین${group ? ` ${escapeHtml(name)}` : ""}! درست حدس زدی.</b>`
    : `❌ <b>${group ? `${escapeHtml(name)}، ` : ""}این بار نشد.</b>`;
  const answerBlock =
    `${escapeHtml(session.couplet[0])}\n${escapeHtml(session.couplet[1])}\n\n` +
    `${verdict}\n` +
    `شاعر: «${escapeHtml(fullPoetName(session.poetLabel))}»`;

  // Legacy session without a round: old single-question behaviour.
  const round = session.roundId
    ? await recordRoundAnswer({
        roundId: session.roundId,
        userId,
        name,
        wasCorrect,
      })
    : null;
  if (!round) {
    const kb = new InlineKeyboard()
      .text(successLabel("🎮 دور تازه"), QUIZ_START_CALLBACK)
      .row()
      .text(dangerLabel("بازگشت"), MAIN_MENU_BACK_CALLBACK);
    await editOrReply(
      ctx,
      `🎮 <b>بازی حدس شاعر</b>\n\n${answerBlock}\n\n` +
        `امتیاز کلی تو: ${faNumber(score.correct)} از ${faNumber(score.total)}`,
      kb
    );
    return;
  }

  const answered = round.results.length;
  if (answered < QUIZ_ROUND_QUESTIONS) {
    const kb = new InlineKeyboard()
      .text(
        successLabel(`🎮 سؤال بعدی (${faNumber(answered + 1)} از ${faNumber(QUIZ_ROUND_QUESTIONS)})`),
        `quiz_next:${round.id}:${answered + 1}`
      )
      .row()
      .text(dangerLabel("بازگشت"), `quiz_quit:${round.id}`);
    await editOrReply(
      ctx,
      `🎮 <b>بازی حدس شاعر</b> — سؤال ${faNumber(answered)} از ${faNumber(QUIZ_ROUND_QUESTIONS)}\n` +
        `${roundScoreLine(round, userId)}\n\n${answerBlock}`,
      kb
    );
    return;
  }

  // 5th answer: round summary card.
  saveAnalyticsEvent(ctx, "quiz_round_finished", { group: round.isGroup });
  const kb = new InlineKeyboard()
    .text(successLabel("🎮 دور تازه"), QUIZ_START_CALLBACK)
    .row();
  if (round.isGroup) {
    kb.text(primaryLabel("🏆 جدول امتیاز"), QUIZ_BOARD_CALLBACK).row();
  }
  kb.text(dangerLabel("بازگشت"), MAIN_MENU_BACK_CALLBACK);

  let summary: string;
  if (round.isGroup) {
    const ranked = rankRoundParticipants(round.participants);
    const medals = ["🥇", "🥈", "🥉"];
    const ranking = ranked
      .map(
        (p, i) =>
          `${medals[i] ?? `${faNumber(i + 1)}.`} ${escapeHtml(p.name || "بازیکن")} — ` +
          `${faNumber(p.correct)} از ${faNumber(p.answered)}`
      )
      .join("\n");
    const winner = ranked[0];
    summary =
      `🏁 <b>پایان دور!</b>\n\n${ranking}\n\n` +
      (winner && winner.correct > 0
        ? `🏆 برندهٔ این دور: <b>${escapeHtml(winner.name || "بازیکن")}</b> با ${faNumber(winner.correct)} پاسخ درست!\n`
        : "این دور برنده نداشت؛ دور بعدی جبران کنید! 🍃\n") +
      `امتیاز کلی تو: ${faNumber(score.correct)} از ${faNumber(score.total)}`;
  } else {
    const mine = round.participants.find((p) => p.userId === userId);
    const correct = mine?.correct ?? round.results.filter(Boolean).length;
    summary =
      `🏁 <b>پایان دور!</b>\n\n` +
      `${quizProgressDots(round.results, QUIZ_ROUND_QUESTIONS + 1)}\n` +
      `نتیجهٔ این دور: <b>${faNumber(correct)} از ${faNumber(QUIZ_ROUND_QUESTIONS)}</b>\n` +
      `${quizRoundVerdict(correct)}\n\n` +
      `امتیاز کلی تو: ${faNumber(score.correct)} از ${faNumber(score.total)}` +
      (score.streak > 1
        ? ` — 🔥 ${faNumber(score.streak)} پاسخ درست پیاپی!`
        : "");
  }
  await editOrReply(
    ctx,
    `🎮 <b>بازی حدس شاعر</b> — سؤال ${faNumber(QUIZ_ROUND_QUESTIONS)} از ${faNumber(QUIZ_ROUND_QUESTIONS)}\n\n` +
      `${answerBlock}\n\n${summary}`,
    kb
  );
}

async function showQuizLeaderboard(ctx: Context): Promise<void> {
  const chatId = chatIdOf(ctx);
  if (chatId === undefined) return;
  const rows = await quizLeaderboard(chatId, 10);
  const kb = new InlineKeyboard()
    .text(successLabel("🎮 دور تازه"), QUIZ_START_CALLBACK)
    .row()
    .text(dangerLabel("بازگشت"), MAIN_MENU_BACK_CALLBACK);
  const medals = ["🥇", "🥈", "🥉"];
  const text =
    rows.length === 0
      ? "🏆 <b>جدول امتیاز</b>\n\nهنوز کسی در این گروه بازی نکرده است. اولین دور را شروع کنید! 🎮"
      : `🏆 <b>جدول امتیاز بازی حدس شاعر</b>\n\n` +
        rows
          .map(
            (r, i) =>
              `${medals[i] ?? `${faNumber(i + 1)}.`} ${escapeHtml(r.name || "بازیکن")} — ` +
              `${faNumber(r.correct)} از ${faNumber(r.total)}` +
              (r.bestStreak > 1
                ? ` (بهترین زنجیره: ${faNumber(r.bestStreak)} 🔥)`
                : "")
          )
          .join("\n");
  await editOrReply(ctx, text, kb);
}

function addQuizHandlers(): void {
  const bot = PersianPoemsTelegramBot.bot;
  if (!bot) return;

  // quiz_start = fresh round; legacy quiz_next (old messages) too.
  bot.callbackQuery(
    new RegExp(`^(${QUIZ_START_CALLBACK}|${QUIZ_NEXT_CALLBACK})$`),
    async (ctx: Context) => {
      await ctx.answerCallbackQuery();
      await startQuiz(ctx);
    }
  );

  bot.callbackQuery(
    /^quiz_next:([a-f\d]{24}):(\d)$/i,
    async (ctx: Context) => {
      const roundId = ctx.match?.[1];
      const expected = Number(ctx.match?.[2] ?? 0);
      if (roundId) await nextQuestion(ctx, roundId, expected);
    }
  );

  // «بازگشت» mid-round abandons the round, then shows the main menu.
  bot.callbackQuery(/^quiz_quit:([a-f\d]{24})$/i, async (ctx: Context) => {
    const roundId = ctx.match?.[1];
    await ctx.answerCallbackQuery();
    if (roundId) {
      await abandonQuizRound(roundId);
      saveAnalyticsEvent(ctx, "quiz_round_abandoned");
    }
    await createPoetListFa(ctx);
  });

  bot.callbackQuery(
    /^qz:([a-f\d]{24}):([a-z]+)$/i,
    async (ctx: Context) => {
      const sessionId = ctx.match?.[1];
      const chosen = ctx.match?.[2];
      if (sessionId && chosen) await answerQuiz(ctx, sessionId, chosen);
    }
  );

  bot.callbackQuery(
    new RegExp(`^${QUIZ_BOARD_CALLBACK}$`),
    async (ctx: Context) => {
      await ctx.answerCallbackQuery();
      saveAnalyticsEvent(ctx, "quiz_leaderboard");
      await showQuizLeaderboard(ctx);
    }
  );
}

/** /start (no payload): abandon any active round so quiz never resumes. */
async function abandonQuizForChat(ctx: Context): Promise<void> {
  const chatId = chatIdOf(ctx);
  if (chatId !== undefined) await abandonActiveQuizRoundsForChat(chatId);
}

export {
  abandonQuizForChat,
  QUIZ_BOARD_CALLBACK,
  QUIZ_NEXT_CALLBACK,
  QUIZ_START_CALLBACK,
  addQuizHandlers,
  showQuizLeaderboard,
  startQuiz,
};
