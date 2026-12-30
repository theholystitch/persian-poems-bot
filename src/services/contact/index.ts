import mongoose from "mongoose";
import ContactMessageSchema from "./schema";

const ContactMessage =
  mongoose.models.ContactMessage ??
  mongoose.model("ContactMessage", ContactMessageSchema);

const CONTACT_DAILY_LIMIT = 5;

/** Pure rate-limit decision (unit-tested). */
function contactAllowed(sentLast24h: number, limit = CONTACT_DAILY_LIMIT): boolean {
  return sentLast24h < limit;
}

async function countContactLast24h(userTelegramId: number): Promise<number> {
  return ContactMessage.countDocuments({
    userTelegramId,
    createdAt: { $gte: new Date(Date.now() - 24 * 3600_000) },
  });
}

async function unreadContactCount(): Promise<number> {
  return ContactMessage.countDocuments({ read: { $ne: true } });
}

export {
  ContactMessage,
  CONTACT_DAILY_LIMIT,
  contactAllowed,
  countContactLast24h,
  unreadContactCount,
};
