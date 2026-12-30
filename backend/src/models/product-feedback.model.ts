import mongoose, { Schema, model, type Model } from 'mongoose';

/** A message sent with "Send feedback" on the website: what to fix or add, from a student or organizer. */
export type ProductFeedbackDocument = {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId | null;
  /** Reply address for someone not signed in; empty when they are (their account email is used). */
  email: string;
  message: string;
  /** The page they were on, so "this button does nothing" can be found. */
  page: string;
  /** QUESTION from the help center's "Still stuck?" form, FEEDBACK from "Send feedback". */
  kind: 'QUESTION' | 'FEEDBACK';
  /** What a question is about, picked from the help center's list. Empty for feedback. */
  topic: string;
  /** OPEN until an admin replies or marks it done. */
  status: 'OPEN' | 'DONE';
  reply: string;
  repliedAt: Date | null;
  repliedBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
};

const productFeedbackSchema = new Schema<ProductFeedbackDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    email: { type: String, default: '', trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    page: { type: String, default: '', trim: true, maxlength: 300 },
    kind: { type: String, enum: ['QUESTION', 'FEEDBACK'], default: 'FEEDBACK' },
    topic: { type: String, default: '', trim: true, maxlength: 60 },
    status: { type: String, enum: ['OPEN', 'DONE'], default: 'OPEN' },
    reply: { type: String, default: '', trim: true, maxlength: 4000 },
    repliedAt: { type: Date, default: null },
    repliedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);

productFeedbackSchema.index({ createdAt: -1 });
productFeedbackSchema.index({ status: 1, createdAt: -1 });

export type ProductFeedbackModelType = Model<ProductFeedbackDocument>;

export const ProductFeedbackModel =
  (mongoose.models.ProductFeedback as ProductFeedbackModelType) ?? model<ProductFeedbackDocument>('ProductFeedback', productFeedbackSchema);
