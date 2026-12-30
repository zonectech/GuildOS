import mongoose, { Schema, model, type HydratedDocument, type Model } from 'mongoose';
import type { ProfileData, UserRole } from '../types';

export type CommunityAccessStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';

export type AccountStatus = 'ACTIVE' | 'BLOCKED';

export type UserDocument = {
  fullName: string;
  /** The name printed on certificates, when it differs from the account name (e.g. full official name). */
  certificateName?: string;
  /** False when the person turned off yearly "On this day" alerts for events they attended. */
  onThisDayAlerts?: boolean;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  /** True for accounts made with Google, until the person sets a password of their own. */
  passwordUnset?: boolean;
  /** When the person last changed their username; changes are allowed once every 30 days. */
  usernameChangedAt?: Date | null;
  role: UserRole;
  emailVerified: boolean;
  newEventEmailEnabled: boolean;
  recommendationEmailEnabled: boolean;
  lastRecommendationEmailAt: Date | null;
  recommendationEmailItems: string[];
  profile: ProfileData;
  onboardingCompleted: boolean;
  communityAccessStatus: CommunityAccessStatus;
  communityAccessNote: string;
  communityAccessEmail: string;
  communityAccessEmailVerified: boolean;
  communityAccessEmailCode: string;
  communityAccessEmailCodeExpires: Date | null;
  communityAccessEmailCodeAttempts: number;
  communityAccessEmailCodeSentAt: Date | null;
  status: AccountStatus;
  /** On event guest lists: everyone, my department only, or hidden (still counted, never named). */
  guestVisibility: 'VISIBLE' | 'DEPARTMENT_ONLY' | 'HIDDEN';
  /** Private: never on public profiles or guest lists. '' = not given. */
  gender: '' | 'FEMALE' | 'MALE' | 'PREFER_NOT_TO_SAY';
  /** Show gender on the public profile. Hidden by default. */
  showGender: boolean;
  /** Optional; shown next to the name only when filled in. */
  pronouns: string;
  blockedAt: Date | null;
  blockReason: string;
  /** Private iCal subscription token (CAL-…) — '' until the user first asks for their feed. */
  calendarToken: string;
  /** Stamped (throttled, ~hourly) on any authenticated request — powers active-user metrics. */
  lastActiveAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const profileSchema = new Schema<ProfileData>(
  {
    username: { type: String, default: '' },
    phoneNumber: { type: String, default: '' },
    bio: { type: String, default: '' },
    tagline: { type: String, default: '', trim: true, maxlength: 80 },
    location: { type: String, default: '' },
    socialLinks: { type: [String], default: [] },
    graduationYear: { type: Number, default: null },
    profileVisibility: { type: String, default: 'PUBLIC' },
    showUniversity: { type: Boolean, default: true },
    showLeadership: { type: Boolean, default: true },
    showCertificates: { type: Boolean, default: true },
    showTimeline: { type: Boolean, default: false },
    availability: { type: String, enum: ['OPEN', 'CASUAL', 'CLOSED'], default: 'CLOSED' },
    jobSeeking: { type: Boolean, default: false },
    internshipSeeking: { type: Boolean, default: false },
    openToRelocation: { type: Boolean, default: false },
    allowRecruiterMessages: { type: Boolean, default: true },
    messageDeleteScope: { type: String, enum: ['EVERYONE', 'ME'], default: 'EVERYONE' },
    preferredIndustries: { type: [String], default: [] },
    university: { type: String, default: '' },
    faculty: { type: String, default: '' },
    department: { type: String, default: '' },
    level: { type: String, default: '' },
    interests: { type: [String], default: [] },
    skills: { type: [String], default: [] },
    avatar: { type: String, default: '' },
    coverImage: { type: String, default: '' },
  },
  { _id: false },
);

const userSchema = new Schema<UserDocument>(
  {
    fullName: { type: String, required: true, trim: true },
    certificateName: { type: String, default: '', trim: true, maxlength: 100 },
    onThisDayAlerts: { type: Boolean, default: true },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    passwordHash: { type: String, required: true },
    passwordSalt: { type: String, required: true },
    passwordUnset: { type: Boolean, default: false },
    usernameChangedAt: { type: Date, default: null },
    // COMMUNITY_LEADER is an audience label only (set on Community Mode approval) — never an
    // authz check. Community permissions live on Membership.role; creation rights on communityAccessStatus.
    role: { type: String, enum: ['STUDENT', 'COMMUNITY_LEADER', 'ADMIN', 'RECRUITER'], default: 'STUDENT' },
    emailVerified: { type: Boolean, default: false },
    newEventEmailEnabled: { type: Boolean, default: true },
    recommendationEmailEnabled: { type: Boolean, default: false },
    lastRecommendationEmailAt: { type: Date, default: null },
    recommendationEmailItems: { type: [String], default: [] },
    profile: { type: profileSchema, default: () => ({}) },
  onboardingCompleted: { type: Boolean, default: false },
    communityAccessStatus: { type: String, enum: ['NONE', 'PENDING', 'APPROVED', 'REJECTED'], default: 'NONE', index: true },
    communityAccessNote: { type: String, default: '' },
    communityAccessEmail: { type: String, default: '' },
    communityAccessEmailVerified: { type: Boolean, default: false },
    communityAccessEmailCode: { type: String, default: '' },
    communityAccessEmailCodeExpires: { type: Date, default: null },
    communityAccessEmailCodeAttempts: { type: Number, default: 0 },
    communityAccessEmailCodeSentAt: { type: Date, default: null },
    status: { type: String, enum: ['ACTIVE', 'BLOCKED'], default: 'ACTIVE', index: true },
    guestVisibility: { type: String, enum: ['VISIBLE', 'DEPARTMENT_ONLY', 'HIDDEN'], default: 'VISIBLE' },
    gender: { type: String, enum: ['', 'FEMALE', 'MALE', 'PREFER_NOT_TO_SAY'], default: '' },
    showGender: { type: Boolean, default: false },
    pronouns: { type: String, default: '', trim: true, maxlength: 30 },
    blockedAt: { type: Date, default: null },
    blockReason: { type: String, default: '' },
    calendarToken: { type: String, default: '', index: true },
    lastActiveAt: { type: Date, default: null, index: true },
    deletedAt: { type: Date, default: null, index: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

export type UserModelType = Model<UserDocument>;
export type UserHydratedDocument = HydratedDocument<UserDocument>;

export const UserModel = (mongoose.models.User as UserModelType) ?? model<UserDocument>('User', userSchema);
