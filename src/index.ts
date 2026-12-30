import connectToDB from "./services/db";
import PersianPoemsTelegramBot from "./services/telegram-bot";
import { addHafezFaCallbacks } from "./poets/hafez/fa";
import { addDefaultCommands } from "./commands";
import { addSelectPoetCallbacks } from "./shared/commands";
import { addDailyDigestCallbacks } from "./shared/daily-digest-settings";
import { addkhayamFaCallbacks } from "./poets/khayyam/fa";
import { addmoulaviFaCallbacks } from "./poets/molana/fa";
import { addSaadiFaCallbacks } from "./poets/saadi/fa";
import { addNezamiFaCallbacks } from "./poets/nezami/fa";
import { addFerdousiFaCallbacks } from "./poets/ferdousi/fa";
import { addGenericPoetCallbacks } from "./poets/generic/fa";
import {
  addPoemNavCallbacks,
  addPoemPageCallbacks,
} from "./shared/poem-nav-callbacks";
import { addAdminAndContactHandlers } from "./shared/admin-panel";
import { addPoetStatsCallbacks } from "./shared/poet-stats";
import { startHealthServer } from "./http/health-server";
import { registerBotCommands } from "./shared/bot-commands";
import { detectInlineSupport } from "./shared/bot-identity";
import { addInlineQueryHandler } from "./shared/inline-mode";
import { addGroupDailyHandlers } from "./shared/group-daily";
import { addPoemActionHandlers } from "./shared/poem-actions";
import { addQuizHandlers } from "./shared/quiz";
import { startWebhookServer } from "./http/webhook-server";
import { scheduleDailyDigest } from "./jobs/daily-digest";
import { alertAdmins, describeError } from "./services/admin-alerts";
import { pingFatal, startHeartbeat } from "./services/heartbeat";
import { scrubError } from "./shared/scrub-secrets";
import { seedFalHistoryFromAnalytics } from "./services/fal-history";
import { addSponsorGate } from "./shared/sponsor-gate";
import { addHelpHandlers } from "./shared/help";
import { warnIfCardFontsMissing } from "./shared/image-card";

const FATAL_NOTIFY_TIMEOUT_MS = 8_000;

function resolveMongoUrl(): string {
  const url = process.env.MONGODB_URL?.trim() || process.env.MANGO_DB_URL?.trim();
  if (!url) {
    throw new Error("Set MONGODB_URL (recommended) or MANGO_DB_URL");
  }
  return url;
}

function resolveTransport(): "webhook" | "polling" {
  const explicit = process.env.BOT_TRANSPORT?.trim().toLowerCase();
  if (explicit === "webhook" || explicit === "polling") return explicit;
  return process.env.NODE_ENV === "production" ? "webhook" : "polling";
}

/** Best-effort fatal notification (heartbeat `/fail` + admin DM), then exit so Docker restarts us. */
function crash(kind: string, err: unknown): void {
  console.error(kind, scrubError(err));
  const notify = Promise.allSettled([
    pingFatal(`${kind}: ${describeError(err)}`),
    alertAdmins(PersianPoemsTelegramBot.bot, `بات کرش کرد (${kind})`, err),
  ]);
  const timeout = new Promise((resolve) => setTimeout(resolve, FATAL_NOTIFY_TIMEOUT_MS));
  void Promise.race([notify, timeout]).then(() => process.exit(1));
}

process.on("uncaughtException", (e) => crash("uncaughtException", e));
process.on("unhandledRejection", (e) => crash("unhandledRejection", e));

async function main() {
  await connectToDB(resolveMongoUrl());
  // Fal-card fonts are fetched, not committed (npm run fetch-fonts).
  warnIfCardFontsMissing();
  // Non-repeating fal: seed history from past analytics (idempotent).
  await seedFalHistoryFromAnalytics();

  // Sponsor forced-join gate first: private updates are membership-
  // checked before any command/callback handler runs.
  addSponsorGate();
  addDefaultCommands();
  addSelectPoetCallbacks();
  addDailyDigestCallbacks();
  addPoemNavCallbacks();
  addPoemPageCallbacks();
  addHafezFaCallbacks();
  addkhayamFaCallbacks();
  addmoulaviFaCallbacks();
  addSaadiFaCallbacks();
  addNezamiFaCallbacks();
  addFerdousiFaCallbacks();
  addGenericPoetCallbacks();
  addPoetStatsCallbacks();
  addAdminAndContactHandlers();
  addInlineQueryHandler();
  addGroupDailyHandlers();
  addPoemActionHandlers();
  addQuizHandlers();
  addHelpHandlers();

  // Before the transport: long polling (`bot.start()`) does not return until the bot stops.
  scheduleDailyDigest(PersianPoemsTelegramBot.bot);
  await registerBotCommands(PersianPoemsTelegramBot.bot);
  // Inline mode (BotFather /setinline) drives share-button type; re-check
  // periodically so enabling it takes effect without a manual restart.
  await detectInlineSupport(PersianPoemsTelegramBot.bot);
  setInterval(
    () => void detectInlineSupport(PersianPoemsTelegramBot.bot),
    30 * 60_000
  ).unref();
  startHeartbeat();

  const transport = resolveTransport();
  if (transport === "webhook") {
    await startWebhookServer(PersianPoemsTelegramBot.bot);
  } else {
    await startHealthServer();
    await PersianPoemsTelegramBot.startPolling();
  }
}

main().catch((err) => crash("startup", err));
