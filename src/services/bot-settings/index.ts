import mongoose from "mongoose";

/**
 * Operator settings stored in Mongo (`bot_settings`, one doc per key) so
 * can change them from the admin panel without a redeploy.
 *
 * Sponsor channel (forced join, 2026-12-30): when enabled, private
 * non-admin users must be a member of the channel to use the bot. The
 * channel may be public (@username) or private (numeric -100… id +
 * invite link); both are stored the same way once resolved via getChat.
 */

export type SponsorChannel = {
  enabled: boolean;
  /** Numeric chat id (negative, -100… for channels). */
  chatId: number;
  username?: string;
  title: string;
  inviteLink?: string;
};

const SponsorChannelSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    chatId: { type: Number, required: true },
    username: { type: String },
    title: { type: String, default: "" },
    inviteLink: { type: String },
  },
  { _id: false }
);

const BotSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    sponsorChannel: { type: SponsorChannelSchema, default: undefined },
  },
  { timestamps: true, collection: "bot_settings" }
);

const BotSettings =
  mongoose.models.BotSettings ??
  mongoose.model("BotSettings", BotSettingsSchema);

const SETTINGS_KEY = "global";

/** Short in-memory cache; invalidated on every save from the panel. */
let cache: { value: SponsorChannel | null; at: number } | null = null;
const CACHE_MS = 30_000;

function toSponsor(raw: unknown): SponsorChannel | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const chatId = Number(r.chatId);
  if (!Number.isFinite(chatId) || chatId === 0) return null;
  return {
    enabled: r.enabled === true,
    chatId,
    username: typeof r.username === "string" && r.username ? r.username : undefined,
    title: typeof r.title === "string" ? r.title : "",
    inviteLink:
      typeof r.inviteLink === "string" && r.inviteLink ? r.inviteLink : undefined,
  };
}

async function getSponsorChannel(): Promise<SponsorChannel | null> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const doc = await BotSettings.findOne({ key: SETTINGS_KEY }).lean();
  const value = toSponsor(
    (doc as { sponsorChannel?: unknown } | null)?.sponsorChannel
  );
  cache = { value, at: Date.now() };
  return value;
}

async function saveSponsorChannel(
  channel: SponsorChannel | null
): Promise<void> {
  await BotSettings.updateOne(
    { key: SETTINGS_KEY },
    channel
      ? { $set: { sponsorChannel: channel } }
      : { $unset: { sponsorChannel: "" } },
    { upsert: true }
  );
  cache = { value: channel, at: Date.now() };
}

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-tested)                                          */
/* ------------------------------------------------------------------ */

/**
 * Parse what the admin sends to identify a channel: `@username`,
 * `https://t.me/username`, a bare username, or a numeric id
 * (`-1001234567890`). Returns a getChat-ready ref or null.
 */
function parseChannelRef(
  input: string
): { kind: "username"; ref: string } | { kind: "id"; ref: number } | null {
  const text = input.trim();
  if (!text) return null;
  if (/^-?\d+$/.test(text)) {
    const id = Number(text);
    return Number.isSafeInteger(id) && id !== 0 ? { kind: "id", ref: id } : null;
  }
  const link = text.match(
    /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([A-Za-z][A-Za-z0-9_]{3,31})\/?(?:\?.*)?$/
  );
  const username = link?.[1] ?? text.replace(/^@/, "");
  if (/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(username)) {
    return { kind: "username", ref: `@${username}` };
  }
  return null;
}

/** Validate/normalize an invite link (private channel join button). */
function parseInviteLink(input: string): string | null {
  const text = input.trim();
  const m = text.match(
    /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(\+[A-Za-z0-9_-]+|joinchat\/[A-Za-z0-9_-]+|[A-Za-z][A-Za-z0-9_]{3,31})\/?(?:\?.*)?$/
  );
  if (!m) return null;
  return `https://t.me/${m[1]}`;
}

/** Join URL for the gate button: invite link wins, else public username. */
function sponsorJoinUrl(channel: SponsorChannel): string | null {
  if (channel.inviteLink) return channel.inviteLink;
  if (channel.username) return `https://t.me/${channel.username}`;
  return null;
}

/** getChatMember status -> counts as joined. */
function isMemberStatus(
  status: string | undefined,
  isMember?: boolean
): boolean {
  if (status === "creator" || status === "administrator" || status === "member") {
    return true;
  }
  if (status === "restricted") return isMember === true;
  return false;
}

/** Bot must be admin/creator in the channel to check other members. */
function botCanCheckMembers(status: string | undefined): boolean {
  return status === "creator" || status === "administrator";
}

export {
  BotSettings,
  botCanCheckMembers,
  getSponsorChannel,
  isMemberStatus,
  parseChannelRef,
  parseInviteLink,
  saveSponsorChannel,
  sponsorJoinUrl,
};
