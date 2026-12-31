// The site's terms, privacy policy and community rules, in plain words. The site name comes from
// lib/brand.ts. Have a lawyer read these before relying on them.
import { BRAND as BRAND_NAME } from './brand';
// Set NEXT_PUBLIC_SUPPORT_EMAIL in Vercel to the inbox you read. Until then no address shows,
// so nobody writes to an inbox that isn't Kintriva's.
export const SUPPORT_EMAIL = (process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? '').trim();
// Who runs Kintriva, as the law should name it (a person or a registered business). Set
// NEXT_PUBLIC_LEGAL_NAME in Vercel; until then the pages say "the Kintriva team".
export const LEGAL_NAME = (process.env.NEXT_PUBLIC_LEGAL_NAME ?? '').trim() || `the ${BRAND_NAME} team`;
const CONTACT = SUPPORT_EMAIL ? `email ${SUPPORT_EMAIL}` : 'send us a message from the Send feedback page';
export type LegalSection = { title: string; paragraphs: readonly string[] };

export const TERMS_UPDATED = 'December 26, 2026';
export const TERMS: readonly LegalSection[] = [
  {
    title: '1. Who we are',
    paragraphs: [
      `${BRAND_NAME} is run by ${LEGAL_NAME} in Nigeria. It helps students find campus events and communities, register, check in, and keep a record of what they took part in. These terms are the agreement between you and us when you use ${BRAND_NAME}.`,
    ],
  },
  {
    title: '2. Your account',
    paragraphs: [
      'You need to be at least 16 to use Kintriva. If you are under 18, a parent or guardian must agree to these terms for you.',
      'Use your real name and keep your password to yourself. You are responsible for what happens on your account. One person, one account: duplicate or fake accounts may be removed.',
      'You can delete your account at any time in Settings, under Your data.',
    ],
  },
  {
    title: '3. Communities and events',
    paragraphs: [
      'Community leaders are responsible for their community, the events they publish, the people they add to their event team, and the certificates they issue. A new community is checked by our team once before it can run events.',
      `Events are run by the communities, not by ${BRAND_NAME}. We are not responsible for what happens at an event, including changes, cancellations or safety at the venue.`,
      'Paid tickets, where an event offers them, are processed by our payment provider. Refunds follow the event’s own refund policy and the law.',
    ],
  },
  {
    title: '4. Attendance and certificates',
    paragraphs: [
      `Certificates and attendance records are issued by the community that ran the event. ${BRAND_NAME} provides the tools and the page where anyone can check a certificate by its ID.`,
      'Faking attendance, for example by sharing your ticket code with someone who isn’t there, or scanning for someone who left, breaks these terms. The community may revoke the record, and we may suspend the account.',
      'A community may correct or revoke a certificate it issued. The certificate’s page always shows its current status.',
    ],
  },
  {
    title: '5. What you post',
    paragraphs: [
      'You own what you post: your profile, photos in event albums, chat messages and posts. You give us permission to store it and show it to the people you chose, only as needed to run Kintriva.',
      'Only post photos you took or have the right to share, and think before posting a photo with other people in it. Anyone in a photo can report it, and the organizer can remove it.',
      'Follow the community rules. We may hide or remove content, and restrict or close accounts, that break them.',
    ],
  },
  {
    title: '6. Things you may not do',
    paragraphs: [
      `Don’t use ${BRAND_NAME} to harass people, post anything unlawful or misleading, send spam, pretend to be someone else, collect other people’s details, or interfere with how the site works.`,
    ],
  },
  {
    title: '7. Our name and software',
    paragraphs: [
      `The ${BRAND_NAME} name, logo, designs and software belong to ${LEGAL_NAME} and may not be used without permission.`,
    ],
  },
  {
    title: '8. Disclaimers and limits',
    paragraphs: [
      `${BRAND_NAME} is offered as it is. We work to keep it running, but we can’t promise it will never be down or never have mistakes.`,
      'As far as the law allows, we are not responsible for indirect losses that come from using Kintriva. Nothing here limits rights you have under Nigerian consumer law.',
    ],
  },
  {
    title: '9. Ending your use',
    paragraphs: [
      'You can stop using Kintriva and delete your account whenever you like. We may suspend or close accounts that break these terms, and we will tell you why unless the law or safety stops us.',
    ],
  },
  {
    title: '10. Changes and contact',
    paragraphs: [
      `We may update these terms as ${BRAND_NAME} changes. We will tell you about important changes in the app or by email before they take effect. These terms are governed by the laws of Nigeria.`,
      `Questions about these terms? ${CONTACT.charAt(0).toUpperCase()}${CONTACT.slice(1)}.`,
    ],
  },
] as const;

export const PRIVACY_UPDATED = 'December 31, 2026';
export const PRIVACY: readonly LegalSection[] = [
  {
    title: '1. Who looks after your data',
    paragraphs: [
      `${BRAND_NAME} is run by ${LEGAL_NAME}, who decides how your personal data is used. We follow the Nigeria Data Protection Act 2023. To ask anything about your data, ${CONTACT}.`,
    ],
  },
  {
    title: '2. What we collect',
    paragraphs: [
      'Account details: your name, email, password (stored scrambled, never readable), and, if you sign up with Google, your Google name and email.',
      'Profile details you choose to add: username, photo, bio, school, department, level, interests, skills, pronouns and gender (gender stays private unless you choose to show it), the name to print on certificates, and other emails you link.',
      'What you do on Kintriva: communities you join, events you register for, your check-in and check-out times, certificates and passport stamps, event team duties, photos you add to event albums, chat messages and posts.',
      'Attendance lists that organizers upload for events held on other sites, which can include your name and email. We use them only to match you to your account.',
      'Payments: for paid tickets, our payment provider handles your card or bank details. We keep only the payment reference, amount and status.',
      'Technical details: your device and browser type, IP address and error reports, used to keep the site secure and fix problems.',
    ],
  },
  {
    title: '3. Why we use it',
    paragraphs: [
      'To run Kintriva for you (our agreement with you): your account, registrations, tickets, check-in, certificates, chats and alerts.',
      'To keep Kintriva safe (our legitimate interest): stopping fake attendance, spam and abuse, and fixing errors.',
      'With your consent, which you can withdraw in Settings at any time: emails about new events, recommendations, and "On this day" memories.',
      'To meet the law: keeping payment records and answering lawful requests.',
      'We never sell your personal data, and we don’t use it for advertising.',
    ],
  },
  {
    title: '4. Who can see it',
    paragraphs: [
      'Anyone with the link: your public profile, if you keep it public, and the check page of each certificate (the name on it, the event, the community and the date). You choose what your profile shows in Settings, under Privacy.',
      'Other students: guest lists show you as you chose (everyone, your department only, or hidden). Album photos show to everyone or only to people who attended, as the person who added them chose.',
      'Community leaders and their event team: your name, email, department and attendance for their own events, so they can run the door and issue certificates. A team list link shows names shortened.',
      'Services that run Kintriva for us, each only for its own job: hosting and database providers that run the site and store its data, a storage service for photos and logos, an email service that sends verification and event emails, an error-reporting service that tells us when something breaks, Google (for "Continue with Google"), an AI service that writes event captions when an organizer asks and answers questions in Ask Kintriva (it gets your question, the page you are on and, if you are signed in, your own status there, such as whether you are registered), and a payment company for paid tickets. They may only use your data to do that job for us.',
    ],
  },
  {
    title: '5. Data stored outside Nigeria',
    paragraphs: [
      'Some of these services store data outside Nigeria, for example in Europe or the United States. We only use providers that protect personal data to a standard the Nigeria Data Protection Act accepts, and share only what each one needs. To ask which services we use at the moment, contact us.',
    ],
  },
  {
    title: '6. How long we keep it',
    paragraphs: [
      'We keep your data while your account is open. When you delete your account, your profile, posts, photos, CVs, linked emails, alerts and settings are deleted straight away, and your places at events that haven’t started are cancelled.',
      'Some records stay without your account: certificates already issued (still checkable by their ID, because others may rely on them), event attendance totals, messages you sent to other people (shown as from a deleted account), and payment records for as long as the law requires.',
      'Backup copies of the database are kept only for a limited time, then deleted.',
    ],
  },
  {
    title: '7. Your rights',
    paragraphs: [
      'You can see and download a copy of your data (Settings, Your data, Download my data), correct it (Settings), delete your account (Settings, Your data, Delete my account), withdraw consent for optional emails and memories, and object to how we use your data.',
      `For anything Settings can’t do, ${CONTACT} and we will answer within 30 days. If you’re not happy with our answer, you can complain to the Nigeria Data Protection Commission.`,
    ],
  },
  {
    title: '8. Security',
    paragraphs: [
      'Passwords are stored scrambled, connections are encrypted, and only the people who run Kintriva can reach the database. Certificates carry a signed record so a fake can be spotted.',
      'No system is perfectly secure. If a breach puts your data at risk, we will tell you and the Nigeria Data Protection Commission as the law requires.',
    ],
  },
  {
    title: '9. Young people',
    paragraphs: [
      'Kintriva is for people aged 16 and over. If you are under 18, a parent or guardian should agree before you sign up. If we learn that someone under 16 has an account, we will delete it.',
    ],
  },
  {
    title: '10. Cookies and storage on your device',
    paragraphs: [
      'We use cookies only to keep you signed in. Kintriva also saves some pages on your device so they open quickly and work offline. We don’t use advertising or tracking cookies.',
    ],
  },
  {
    title: '11. Changes to this policy',
    paragraphs: [
      'We may update this policy as Kintriva changes. We will tell you about important changes in the app or by email, and the date at the top always shows the latest version.',
    ],
  },
] as const;

export const RULES_UPDATED = 'December 26, 2026';
export const RULES: readonly LegalSection[] = [
  {
    title: 'Be kind and respectful',
    paragraphs: [
      'No harassment, bullying, threats, hate speech or insults about anyone’s tribe, religion, gender, disability or background. Disagree with ideas, not people.',
    ],
  },
  {
    title: 'Be real',
    paragraphs: [
      'Use your real name. Don’t pretend to be another student, a lecturer, a club or a school. Don’t create fake events or fake communities.',
    ],
  },
  {
    title: 'Keep attendance honest',
    paragraphs: [
      'Only check in for yourself, and only when you’re there. Don’t share your ticket code, and leaders, don’t mark people present who didn’t come. Fake attendance gets certificates revoked.',
    ],
  },
  {
    title: 'Photos and posts',
    paragraphs: [
      'Only add photos from the event that you took or may share. No nudity, violence or anything that embarrasses someone. If someone in a photo asks you to remove it, please do.',
      'No spam, scams, pyramid schemes, or selling things nobody asked about in chats.',
    ],
  },
  {
    title: 'Respect privacy',
    paragraphs: [
      'Don’t share other people’s phone numbers, addresses or private messages without their permission. Team list links are for the team only.',
    ],
  },
  {
    title: 'Reporting',
    paragraphs: [
      'Use Report on a photo, post or message that breaks these rules. Community leaders and our team review reports. Breaking the rules can lead to removed content, a warning, or a closed account.',
    ],
  },
] as const;
