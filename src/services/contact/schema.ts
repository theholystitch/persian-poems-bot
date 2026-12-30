import mongoose from "mongoose";

const { Schema } = mongoose;

/**
 * «تماس با مدیر» messages. Each user message is stored, copied to every
 * admin chat, and the admin-side message ids are kept in `deliveries` so an
 * admin replying to that copy in the bot chat can be relayed back to the
 * user (admin message_id -> this document -> user chat).
 */
const ContactMessageSchema = new Schema(
  {
    userTelegramId: { type: Number, required: true, index: true },
    userChatId: { type: Number, required: true },
    firstName: { type: String },
    lastName: { type: String },
    username: { type: String },
    /** text | photo | voice | other */
    kind: { type: String, default: "text" },
    text: { type: String, default: "" },
    /** Original message id in the user's chat (for copyMessage). */
    sourceMessageId: { type: Number },
    read: { type: Boolean, default: false, index: true },
    deliveries: [
      {
        adminTelegramId: { type: Number, required: true },
        /** Header message id in the admin chat (reply target). */
        headerMessageId: { type: Number },
        /** Copied user message id in the admin chat (reply target). */
        copiedMessageId: { type: Number },
      },
    ],
    adminReplies: [
      {
        adminTelegramId: { type: Number },
        text: { type: String },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true, collection: "contact_messages" }
);

ContactMessageSchema.index({ createdAt: -1 });
ContactMessageSchema.index({ "deliveries.headerMessageId": 1 });
ContactMessageSchema.index({ "deliveries.copiedMessageId": 1 });

export default ContactMessageSchema;
