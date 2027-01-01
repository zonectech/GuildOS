/**
 * What each Kintriva page is for and what to do there, so Ask Kintriva can answer "what do I do next?"
 * for the page the person is on. The site sends only the page address and a short step or tab label.
 * Keep these in step with the pages: they say only what the page shows.
 */
export type PageGuide = { name: string; about: string; keys: string[]; steps?: Record<string, string> };

const G: [RegExp, PageGuide][] = [
  [/^\/$/, { name: 'Home', about: 'The home page shows events and communities to explore. Press an event to open it, or a community to see its page. Use the + button to create an event.', keys: ['what-is-kintriva', 'how-register', 'join-community'] }],
  [/^\/events\/new$/, { name: 'Create an event', about: 'The event steps: Basics, How students join, Certificate, then Preview. Press Next to move on. Fields marked required must be filled before the next step. The last step has Publish event.', keys: ['create-event', 'registration-on-luma', 'bring-attendance'], steps: {
    'Basics': 'Basics: pick who hosts it, then fill the title, event type, description, what to bring, tags, start and end time, and where it happens (in person, online, or both) with the venue or online link. You can add a flyer.',
    'How students join': 'How students join: choose On Kintriva (students register here, get a QR pass and earn a stamp) or External link (students register on Luma, Eventbrite or another site, a listing only). For On Kintriva, set the capacity, when registration closes, Registration access (Open, Approval, or Invite only), Who can attend (Everyone or My school only), Who can find it (Listed, or Only with the link) and any registration questions. For an external link, paste the official registration link.',
    'Certificate': 'Certificate: choose Give certificates or No certificate. With certificates you set how attendees and helpers qualify, for example scanned in at the door or on the event team. You finalize attendance after the event.',
    'Preview': 'Preview: check how the event will look, go back to fix anything, then press Publish event.',
  } }],
  [/^\/events\/[^/]+\/edit$/, { name: 'Edit event', about: 'The same steps as creating an event. Change what you need and press Save changes on the last step.', keys: ['create-event'] }],
  [/^\/events\/[^/]+\/manage$/, { name: 'Event workspace', about: 'The organizer\u2019s workspace for one event, in tabs: Overview, Attendees, Reports, Registration form and Team. Overview has the event\u2019s numbers, sharing, the report download and, after the event, the attendance steps.', keys: ['add-helpers', 'bring-attendance', 'event-report', 'event-hosts'], steps: {
    'overview tab': 'Overview tab: see registrations and check-ins, share the event, download the report, and after the event review and finalize attendance so stamps and certificates go out.',
    'people tab': 'Attendees tab: see everyone who registered, approve or decline requests on approval events, and check people in or out by hand.',
    'reports tab': 'Reports tab: read and respond to reports students sent about the event.',
    'form tab': 'Registration form tab: add or change the questions students answer when they register.',
    'team tab': 'Team tab: add helpers with their duty and arrival time. Helpers can scan passes at the door and get their own stamp. You can share the duty list. Hosts lists a chief host, host or co-host by name, with a Kintriva handle if they have one. Speakers and Sponsors are here too.',
  } }],
  [/^\/events\/[^/]+\/team$/, { name: 'Event team list', about: 'The list of helpers for an event with each person\u2019s duty, arrival time and the organizer\u2019s note. Save as PDF keeps a copy.', keys: ['add-helpers'] }],
  [/^\/events\/going$/, { name: 'My events', about: 'Events you registered for. Press Show pass to open your QR pass for the door. Events on another site show a Ticket on link instead, because their ticket is on that site.', keys: ['where-pass', 'check-in', 'cancel-place', 'registration-on-luma'] }],
  [/^\/events\/saved$/, { name: 'Saved events', about: 'Events you saved to look at later. Open one to register.', keys: ['how-register'] }],
  [/^\/events\/hosting$/, { name: 'Organize', about: 'Events you run. Open one to reach its workspace, or press + to create a new event.', keys: ['create-event', 'add-helpers', 'event-report'] }],
  [/^\/events$/, { name: 'Events list', about: 'All listed events. Use the categories and filters to narrow the list, then open an event to read it and register.', keys: ['how-register', 'need-account'] }],
  [/^\/(events|e)\/[^/]+$/, { name: 'Event page', about: 'One event: what it is, when and where, who runs it, and whether it gives a certificate. Press Register to get a place. After registering, your pass shows on this page and in My events. An event run on another site sends you there to register.', keys: ['how-register', 'where-pass', 'waitlist', 'cancel-place', 'registration-on-luma', 'other-site-email'] }],
  [/^\/communities$/, { name: 'Communities list', about: 'All communities. Open one to see its events and join. To start your own, choose Request to create one.', keys: ['join-community', 'start-community'] }],
  [/^\/communities\/request(\/status)?$/, { name: 'Request a community', about: 'The steps to request a new community: Details, Evidence, then Review. Give the community\u2019s name, handle, school, category and what it does, then show you lead it with a verified school email or a letter, and submit for review. A campus chapter of an organization must use a school email from its school, and after approval the owner adds the program email in Settings. Our team checks each new community once.', keys: ['start-community', 'campus-chapter'] }],
  [/^\/communities\/new$/, { name: 'Set up a community', about: 'Set up an approved community: its name, logo, cover image and links.', keys: ['start-community'] }],
  [/^\/communities\/[^/]+\/manage$/, { name: 'Community workspace', about: 'The leaders\u2019 workspace for a community, in tabs: Overview, Members, Events and, for the owner, Settings.', keys: ['create-event', 'start-community', 'campus-chapter'], steps: {
    'overview tab': 'Overview tab: the next event, member numbers and check-ins per event.',
    'members tab': 'Members tab: accept or decline join requests, and set each member\u2019s role.',
    'events tab': 'Events tab: the community\u2019s drafts, upcoming and past events. Open one to manage it, or create a new event.',
    'settings tab': 'Settings tab: the name, logo, cover image, links, and how people join. For a campus chapter, Campus chapter of holds the organization, its logo, the school email and the program email with its code, and Send for review.',
  } }],
  [/^\/communities\/join\/[^/]+$/, { name: 'Community invite', about: 'An invitation to join a community. Press Join to accept it.', keys: ['join-community'] }],
  [/^\/communities\/[^/]+$/, { name: 'Community page', about: 'One community: what it does, its events and members. Press Join to become a member. Members can open the community\u2019s group chat from the top of the page, and leave from the Joined menu.', keys: ['join-community', 'leave-community'] }],
  [/^\/me$/, { name: 'Your profile', about: 'Your profile as others see it: your stamps, events you went to, communities and certificates. Press Edit profile to change it.', keys: ['who-sees-profile', 'profile-links'] }],
  [/^\/me\/edit$/, { name: 'Profile settings', about: 'Change your name, photo, tagline, school details, links and privacy. Press Save when you are done.', keys: ['certificate-name', 'profile-links', 'who-sees-profile', 'google-password', 'data-delete'] }],
  [/^\/me\/certificates$/, { name: 'Your certificates', about: 'Certificates you earned. Open one to view, download or share it.', keys: ['when-certificate', 'no-certificate', 'certificate-name', 'check-certificate'] }],
  [/^\/certificates(\/[^/]+)?$/, { name: 'Certificates', about: 'Certificates on Kintriva. Anyone can check a certificate here by its code.', keys: ['check-certificate', 'when-certificate'] }],
  [/^\/u\/[^/]+$/, { name: 'Someone\u2019s profile', about: 'A student\u2019s public profile: their stamps, events and communities.', keys: ['who-sees-profile'] }],
  [/^\/onboarding$/, { name: 'Finish setting up', about: 'Three short steps: your school, your interests, then communities to join. Skip for now is there if you want to do it later. Press Start exploring at the end.', keys: ['what-is-kintriva', 'join-community'] }],
  [/^\/signup$/, { name: 'Sign up', about: 'Make an account with Google, or with your email and a password. You then get a verification email.', keys: ['need-account', 'no-verify-email', 'google-password'] }],
  [/^\/login$/, { name: 'Log in', about: 'Log in with Google or your email and password. Forgot password sends you a reset link.', keys: ['cant-log-in', 'google-password'] }],
  [/^\/(forgot-password|reset-password)$/, { name: 'Reset your password', about: 'Enter your email to get a reset link, then choose a new password from the link.', keys: ['cant-log-in', 'google-password'] }],
  [/^\/verify-email$/, { name: 'Verify your email', about: 'Open the link in the verification email. You can ask for a new one if it didn\u2019t arrive.', keys: ['no-verify-email'] }],
  [/^\/(inbox|notifications)(\/.*)?$/, { name: 'Inbox', about: 'Your chats, announcements and notifications.', keys: [] }],
  [/^\/(privacy|terms|rules)$/, { name: 'Policies', about: 'Kintriva\u2019s policies.', keys: ['data-delete', 'who-sees-profile'] }],
];

/** The guide for a page address, and the step or tab text that fits its label, if any. */
export function pageGuide(path: string, hint = ''): { guide: PageGuide; step: string } | null {
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  const hit = G.find(([re]) => re.test(clean));
  if (!hit) return null;
  const guide = hit[1];
  const h = hint.toLowerCase();
  const step = guide.steps ? Object.entries(guide.steps).find(([k]) => h.includes(k.toLowerCase()))?.[1] ?? '' : '';
  return { guide, step };
}
