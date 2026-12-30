import mongoose, { Schema, model, type Model } from 'mongoose';

/** "Did this help?" on one help-center answer: running yes and no counts, so weak answers can be rewritten. */
export type HelpVoteDocument = { _id: mongoose.Types.ObjectId; key: string; yes: number; no: number; createdAt: Date; updatedAt: Date };

const helpVoteSchema = new Schema<HelpVoteDocument>(
  {
    key: { type: String, required: true, unique: true, trim: true, maxlength: 80 },
    yes: { type: Number, default: 0 },
    no: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false },
);

export const HelpVoteModel = (mongoose.models.HelpVote as Model<HelpVoteDocument>) ?? model<HelpVoteDocument>('HelpVote', helpVoteSchema);
