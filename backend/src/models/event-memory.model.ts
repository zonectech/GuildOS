import mongoose, { Schema, model, type Model } from 'mongoose';

/** Who can see a photo in an event's album. */
export type EventMemoryAudience = 'PUBLIC' | 'ATTENDEES';

/**
 * One photo in an event's album (its "memories"), added by someone who was at the event or by
 * one of its organizers. Organizers can hide a photo; three reports hide it until they look.
 */
export type EventMemoryDocument = {
  _id: mongoose.Types.ObjectId;
  eventId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  image: string;
  caption: string;
  audience: EventMemoryAudience;
  /** Added by an organizer of the event (shown with a Host tag). */
  fromHost: boolean;
  hidden: boolean;
  hiddenBy: mongoose.Types.ObjectId | null;
  reportedBy: mongoose.Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
};

const eventMemorySchema = new Schema<EventMemoryDocument>(
  {
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    image: { type: String, required: true },
    caption: { type: String, default: '', trim: true, maxlength: 200 },
    audience: { type: String, enum: ['PUBLIC', 'ATTENDEES'], default: 'PUBLIC' },
    fromHost: { type: Boolean, default: false },
    hidden: { type: Boolean, default: false },
    hiddenBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reportedBy: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [] },
  },
  { timestamps: true, versionKey: false },
);

eventMemorySchema.index({ eventId: 1, createdAt: -1 });
eventMemorySchema.index({ userId: 1, eventId: 1 });

export type EventMemoryModelType = Model<EventMemoryDocument>;

export const EventMemoryModel =
  (mongoose.models.EventMemory as EventMemoryModelType) ?? model<EventMemoryDocument>('EventMemory', eventMemorySchema);
