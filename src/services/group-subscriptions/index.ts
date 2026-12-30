import mongoose from "mongoose";

/**
 * Group daily-poem subscriptions: a group admin runs /daily_on and the bot
 * posts a morning poem (08:00 Tehran, same scheduler as user digests).
 * `enabled=false` after /daily_off, bot removal, or a 403 on send.
 */

const GroupSubscriptionSchema = new mongoose.Schema(
  {
    chatId: { type: Number, required: true, unique: true, index: true },
    title: { type: String },
    chatType: { type: String },
    enabled: { type: Boolean, default: false, index: true },
    addedBy: { type: Number },
    /** Poet ids the morning poem is drawn from. Empty = all 10 poets. */
    poets: { type: [String], default: undefined },
    deactivatedReason: { type: String },
  },
  { timestamps: true, collection: "group_subscriptions" }
);

const GroupSubscription =
  mongoose.models.GroupSubscription ??
  mongoose.model("GroupSubscription", GroupSubscriptionSchema);

export type GroupSub = {
  chatId: number;
  title?: string;
  enabled: boolean;
  poets?: string[];
};

/** Pure: only group/supergroup chats can subscribe (not private/channel). */
function isGroupChatType(type: string | undefined): boolean {
  return type === "group" || type === "supergroup";
}

/** Pure: Telegram member statuses allowed to toggle the subscription. */
function canManageGroupDaily(status: string | undefined): boolean {
  return status === "creator" || status === "administrator";
}

async function setGroupDailyEnabled(opts: {
  chatId: number;
  title?: string;
  chatType?: string;
  enabled: boolean;
  addedBy?: number;
}): Promise<void> {
  await GroupSubscription.findOneAndUpdate(
    { chatId: opts.chatId },
    {
      $set: {
        title: opts.title,
        chatType: opts.chatType,
        enabled: opts.enabled,
        ...(opts.addedBy ? { addedBy: opts.addedBy } : {}),
      },
      $unset: { deactivatedReason: "" },
    },
    { upsert: true }
  );
}

/** Morning-poem on/off for one group (false when never subscribed). */
async function getGroupDailyEnabled(chatId: number): Promise<boolean> {
  const sub = await GroupSubscription.findOne({ chatId })
    .select("enabled")
    .lean<{ enabled: boolean }>();
  return sub?.enabled === true;
}

async function listEnabledGroups(): Promise<GroupSub[]> {
  return GroupSubscription.find({ enabled: true })
    .select("chatId title enabled poets")
    .lean<GroupSub[]>();
}

async function deactivateGroup(chatId: number, reason: string): Promise<void> {
  try {
    await GroupSubscription.updateOne(
      { chatId },
      { $set: { enabled: false, deactivatedReason: reason } }
    );
  } catch (e) {
    console.error("deactivateGroup failed", chatId, e);
  }
}

async function groupDailyStats(): Promise<{
  enabled: number;
  total: number;
  titles: string[];
}> {
  const [enabled, total, groups] = await Promise.all([
    GroupSubscription.countDocuments({ enabled: true }),
    GroupSubscription.countDocuments({}),
    GroupSubscription.find({ enabled: true })
      .select("title chatId")
      .limit(10)
      .lean<{ title?: string; chatId: number }[]>(),
  ]);
  return {
    enabled,
    total,
    titles: groups.map((g) => g.title || String(g.chatId)),
  };
}

export {
  GroupSubscription,
  canManageGroupDaily,
  deactivateGroup,
  getGroupDailyEnabled,
  groupDailyStats,
  isGroupChatType,
  listEnabledGroups,
  setGroupDailyEnabled,
};
