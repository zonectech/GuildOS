import mongoose, { Schema, model, type HydratedDocument, type Model } from 'mongoose';

export type EventVolunteerDocument = {
  eventId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  fullName: string;
  role: string;
  /** The job at this event: Door, Registration desk, Ushering… ('' = not given one yet). */
  duty: string;
  /** A short word from the organizer for this person (where to stand, what to bring). */
  dutyNote: string;
  /** When to arrive, if the organizer set it. */
  reportAt: Date | null;
  addedBy: mongoose.Types.ObjectId | null;
  /** When they showed up for their duty: marked by an organizer (for example when handing over a tag), or by their first scan at the door. Only people marked here get credit. */
  presentAt: Date | null;
  /** Multi-day events: the days (YYYY-MM-DD, event time zone) they were marked as here. */
  presentDays: string[];
  presentBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
};

const eventVolunteerSchema = new Schema<EventVolunteerDocument>(
  {
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    fullName: { type: String, default: '', trim: true },
    role: { type: String, default: '', trim: true },
    duty: { type: String, default: '', trim: true, maxlength: 40 },
    dutyNote: { type: String, default: '', trim: true, maxlength: 200 },
    reportAt: { type: Date, default: null },
    addedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    presentAt: { type: Date, default: null },
    presentDays: { type: [String], default: [] },
    presentBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    createdAt: { type: Date, default: () => new Date() },
  },
  {
    timestamps: false,
    versionKey: false,
  },
);

// One volunteer credit per user per event.
eventVolunteerSchema.index({ eventId: 1, userId: 1 }, { unique: true });

export type EventVolunteerModelType = Model<EventVolunteerDocument>;
export type EventVolunteerHydratedDocument = HydratedDocument<EventVolunteerDocument>;

export const EventVolunteerModel =
  (mongoose.models.EventVolunteer as EventVolunteerModelType) ??
  model<EventVolunteerDocument>('EventVolunteer', eventVolunteerSchema);
