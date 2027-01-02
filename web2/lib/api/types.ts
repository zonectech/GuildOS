/**
 * The app's data models. Presentation components only ever see these types, never raw backend rows,
 * so swapping a mock for a real endpoint later touches lib/api only.
 */

export type EventType = 'WORKSHOP' | 'SEMINAR' | 'MEETUP' | 'SOCIAL' | 'CONFERENCE' | 'CAREER_FAIR' | 'HACKATHON' | 'TRAINING' | 'BOOTCAMP' | string;
export type EventStatus = 'DRAFT' | 'ANNOUNCED' | 'PUBLISHED' | 'POSTPONED' | 'CHECK_IN' | 'CHECK_OUT' | 'COMPLETED' | 'ARCHIVED';
export type EventPhase = 'BEFORE' | 'LIVE' | 'AFTER' | 'CANCELLED';
export type CertificateOffer = 'INSTANT' | 'AFTER_EVENT' | 'NONE';

export interface School { name: string }

export interface User {
  id: string;
  fullName: string;
  email: string;
  username?: string;
  avatar?: string;
  school?: string;
  /** Not stored by the backend yet. */
  department?: string;
  level?: string;
  guestListVisibility: GuestVisibility;
  /** ADMIN accounts are the platform reviewers. */
  role: string;
  /** Finished onboarding (school, interests). */
  onboarded?: boolean;
  /** Has confirmed their email address. Unverified people can browse and register, but get no certificate and cannot start a community. */
  emailVerified?: boolean;
}

export type CommunityCategory = 'TECH' | 'FAITH' | 'CAREER' | 'ARTS' | 'SPORTS' | 'DEPARTMENTAL' | 'SOCIAL' | 'HEALTH' | 'ENTREPRENEURSHIP' | 'OTHER';

export interface Community {
  id: string;
  name: string;
  slug: string;
  logo: string;
  school?: string;
  verified: boolean;
  /** Filled in by the Communities stage. */
  cover?: string;
  bio?: string;
  category?: CommunityCategory | string;
  eventCount?: number;
  /** The organizer's crest colour, picked from brand-safe options. */
  accent?: 'green' | 'gold' | 'coral' | 'ink';
  memberCount?: number;
  links?: { whatsapp?: string; instagram?: string; x?: string };
}

/** Lead: full control and can hand over. Admin: runs events, scans, manages members. Member. */
export type CommunityRole = 'LEAD' | 'ADMIN' | 'MEMBER';

export interface CommunityMembership {
  communityId: string;
  userId: string;
  role: CommunityRole;
  joinedAt: string;
  muted: boolean;
  /** Stamps this member has from this community; 5 or more unlocks the "Regular" badge. */
  stampCount: number;
}

export interface Event {
  waitlistEnabled?: boolean;
  whatToBring?: string;
  tags?: string[];
  id: string;
  slug: string;
  title: string;
  type: EventType;
  status: EventStatus;
  mode: 'PHYSICAL' | 'HYBRID' | 'VIRTUAL';
  summary: string;
  description: string;
  cover: string;
  startDate: string | null;
  endDate: string | null;
  timezone: string;
  venue: string;
  /** The organizer’s written directions, for places a map can’t find. */
  directions?: string;
  state: string;
  community: Community;
  goingCount: number;
  checkedInCount: number;
  attendedCount: number;
  capacity: number;
  certificate: CertificateOffer;
  cancellationReason: string;
  registrationPolicy: 'OPEN' | 'APPROVAL' | 'INVITE';
  registrationClosed: boolean;
  registrationDeadline: string | null;
  /** Set when people register on another site (Luma, Eventbrite...). */
  externalRegistration: { url: string; label: string } | null;
  /** Listed here, run on another site: we don't scan it and never promise attendance for it. */
  external: boolean;
  /** The organizer has finalized attendance. Until then nothing about attendance is settled. */
  finalized: boolean;
  /** When attendance will be finalized automatically if the organizer does nothing (null if it won't be). */
  finalizesAt: string | null;
  multiDay: boolean;
  /** The organizer's own message for people sharing the event; '' means the default message. */
  shareCaption: string;
}

export type RegistrationStatus = 'PENDING_APPROVAL' | 'CONFIRMED' | 'WAITLISTED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'COMPLETED' | 'PARTIAL_ATTENDANCE' | 'CANCELLED' | 'REJECTED' | 'NO_SHOW';

export interface Registration {
  answers?: { key: string; label: string; value: string }[];
  id: string;
  status: RegistrationStatus;
  qrToken: string;
  passCode?: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  /** How this person attends: fixed by the event's mode, chosen at registration on a hybrid event. */
  attendanceMode?: 'ONLINE' | 'PHYSICAL' | null;
}

export interface Attendance { checkInAt: string | null; checkOutAt: string | null; counted: boolean }

export type GuestVisibility = 'VISIBLE' | 'DEPARTMENT_ONLY' | 'HIDDEN';

export interface GuestListEntry {
  id: string;
  name: string;
  username: string;
  profileAccessible: boolean;
  avatar: string;
  school: string;
  department: string;
  level: string;
  stampCount: number;
  visibility: GuestVisibility;
  checkedIn: boolean;
  attended: boolean;
  isHost: boolean;
  joinedAt: string;
  topCommunities: string[];
  eventsInCommon: number;
}

export interface GuestList {
  /** Real: the number of registrations. Hidden guests count here but are not listed. */
  count: number;
  checkedIn: number;
  entries: GuestListEntry[];
  highlights: { department: number; level: number; attendedWithBefore: number };
  /** True when entries are sample placeholders instead of attendee records from the API. */
  preview: boolean;
  /** From the API: the organizer has finalized attendance for this event. */
  finalized: boolean;
}

export interface Stamp {
  eventId: string;
  eventTitle: string;
  eventSlug: string;
  date: string | null;
  role: 'ATTENDED' | 'HOSTED' | 'CO_HOSTED' | 'HELPED';
  attendedWith: number;
  /** HELPED stamps: their duty on the event team, if any. */
  duty?: string;
  certificateSerial: string | null;
  communityName: string;
  communitySlug: string;
  /** Event type and flyer, and the host's logo, for the profile's event cards. */
  eventType: string;
  eventCover: string;
  communityLogo: string;
}

export interface Certificate { serial: string; eventTitle: string; issuedAt: string }
export interface Rating { rating: number; comment: string }

export interface RegistrationQuestion {
  key: string;
  label: string;
  type: 'TEXT' | 'PHONE' | 'SELECT' | 'YES_NO' | 'LINK';
  options: string[];
  platform: string;
  required: boolean;
}

export interface EventDetail {
  registrationQuestions: RegistrationQuestion[];
  event: Event;
  viewerRegistration: Registration | null;
  viewerCertificateSerial: string | null;
  /** From the API: attendance is finalized AND this viewer's record counted. */
  viewerAttended: boolean;
  viewerRating: Rating | null;
  canManage: boolean;
  /** An organizer, or a student an organizer assigned as this event's Event Helper. */
  canScan: boolean;
  /** This viewer is an Event Helper here (and not an organizer). */
  viewerIsHelper: boolean;
  /** A Volunteer in a hosting community: on the door team of every event it hosts. */
  viewerIsCommunityVolunteer: boolean;
  /** The viewer's job on this event's team, if an organizer gave them one. */
  viewerDuty: { duty: string; note: string; reportAt: string | null } | null;
  organizer: { id: string; name: string; username: string; avatar: string } | null;
  personCoHosts: { id: string; name: string; username: string; avatar: string }[];
  /** Hosts typed in by the organizer: chief host first. username is empty when they have no public Kintriva profile. */
  namedHosts: { id: string; role: 'CHIEF_HOST' | 'HOST' | 'CO_HOST'; name: string; username: string; avatar: string }[];
  viewerPersonHostInvite: { id: string } | null;
  viewerPartnershipInvite: { partnershipId: string; communityName: string } | null;
  saved: boolean;
  speakers: { id: string; name: string; title: string; organization: string; photo: string; role: string }[];
  sponsors: { id: string; name: string; logo: string; website: string; onCertificate: boolean }[];
  /** A verified chapter's organization, filled in automatically; `hidden` when the organizer hid it here. */
  chapterSponsor: { name: string; logo: string; hidden: boolean } | null;
  coHosts: Community[];
  contacts: { name: string; phone: string; email: string }[];
}
