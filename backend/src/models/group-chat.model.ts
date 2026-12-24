import mongoose, { Schema, model } from 'mongoose';

const reactionSchema = new Schema(
  {
    emoji: { type: String, required: true },
    userIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  { _id: false },
);

const groupChatMessageSchema = new Schema(
  {
    roomId: { type: Schema.Types.ObjectId, ref: 'GroupChatRoom', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    membershipId: { type: Schema.Types.ObjectId, ref: 'Membership', default: null },
    role: { type: String, default: 'Member' },
    title: { type: String, default: '' },
    content: { type: String, required: true, maxlength: 2000 },
    replyToMessageId: { type: Schema.Types.ObjectId, ref: 'GroupChatMessage', default: null },
    reactions: { type: [reactionSchema], default: [] },
    deletedAt: { type: Date, default: null },
    /** Set when the sender edited it; `history` keeps each earlier version for moderation. */
    editedAt: { type: Date, default: null },
    history: { type: [{ _id: false, content: { type: String, default: '' }, replacedAt: { type: Date, default: () => new Date() } }], default: [] },
    createdAt: { type: Date, default: () => new Date(), index: true },
    updatedAt: { type: Date, default: () => new Date() },
  },
  {
    versionKey: false,
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
  },
);

groupChatMessageSchema.index({ roomId: 1, _id: -1 });
groupChatMessageSchema.index({ roomId: 1, createdAt: -1 });

const groupChatRoomSchema = new Schema(
  {
    kind: { type: String, enum: ['COMMUNITY', 'EVENT'], required: true, index: true },
    communityId: { type: Schema.Types.ObjectId, ref: 'Community', required: true, index: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', default: null, index: true },
    title: { type: String, required: true },
    lastMessageAt: { type: Date, default: () => new Date(), index: true },
    pinnedMessageId: { type: Schema.Types.ObjectId, ref: 'GroupChatMessage', default: null },
    pinnedMessageIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  {
    versionKey: false,
    timestamps: true,
  },
);

groupChatRoomSchema.index({ communityId: 1, kind: 1, lastMessageAt: -1 });
groupChatRoomSchema.index({ kind: 1, communityId: 1, eventId: 1 }, { unique: true });

/** When each person last opened a room, so the room list can show what's new. */
const groupChatReadSchema = new Schema(
  {
    roomId: { type: Schema.Types.ObjectId, ref: 'GroupChatRoom', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    lastReadAt: { type: Date, default: () => new Date(0) },
  },
  { versionKey: false },
);
groupChatReadSchema.index({ roomId: 1, userId: 1 }, { unique: true });

export const GroupChatReadModel: mongoose.Model<any> = mongoose.models.GroupChatRead || model('GroupChatRead', groupChatReadSchema);
export const GroupChatRoomModel: mongoose.Model<any> = mongoose.models.GroupChatRoom || model('GroupChatRoom', groupChatRoomSchema);
export const GroupChatMessageModel: mongoose.Model<any> = mongoose.models.GroupChatMessage || model('GroupChatMessage', groupChatMessageSchema);
