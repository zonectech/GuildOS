// A copy of web2/lib/help.ts. Keep the two in step: the help center shows these answers, and Ask Kintriva answers from them.
/** The help center's answers, grouped by topic. Each key is stable, because "Did this help?" votes are stored by it. */
/** link: the page where they do it, offered as a button with the answer. */
export type HelpAnswer = { key: string; q: string; a: string; link?: { href: string; label: string } };
export type HelpGroup = { title: string; items: HelpAnswer[] };

export const HELP_TOPICS = ['Registering or my pass', 'Certificates', 'Events on another site', 'Communities', 'Running an event', 'My account', 'Something else'] as const;

export const HELP: HelpGroup[] = [
  { title: 'Getting started', items: [
    { key: 'what-is-kintriva', q: 'What is Kintriva?', a: 'A place to find campus events and communities. You register, show your pass at the door, and each event you attend adds a stamp to your profile, with a certificate when the event offers one.' },
    { key: 'need-account', q: 'Do I need an account to look at events?', a: 'No. Anyone can browse events and communities. You need an account to register, save events or join a community.', link: { href: '/signup', label: 'Create an account' } },
    { key: 'google-password', q: 'I signed up with Google. Can I also use a password?', a: 'Yes. Use Forgot password on the login page with your Google email, then set a password from the link we send you.', link: { href: '/forgot-password', label: 'Set a password' } },
    { key: 'cant-log-in', q: 'I can’t log in to my account', a: 'Use Forgot password on the login page to reset it. If your email was never verified, sign in and we will offer to send a new verification link.', link: { href: '/forgot-password', label: 'Reset my password' } },
    { key: 'no-verify-email', q: 'I didn’t get the email or the code', a: 'Check your spam or junk folder first, and mark it Not spam so the next one lands in your inbox. For the verification email, sign in and send it again from the banner at the top of the site. For a 6-digit code, press Resend after a minute.' },
  ] },
  { title: 'Registering and passes', items: [
    { key: 'how-register', q: 'How do I register for an event?', a: 'Open the event and press Register. Some events ask a few questions first. Once you’re in, your pass appears on the event page and in My events.', link: { href: '/events', label: 'Find an event' } },
    { key: 'where-pass', q: 'Where is my pass?', a: 'Open the account menu, then My events, and press Show pass. It also works without internet once it has loaded.', link: { href: '/events/going', label: 'Open My events' } },
    { key: 'check-in', q: 'How does check-in work?', a: 'Show your pass at the door so the team can scan you in, and again when you leave if the event checks people out. That is what turns into your stamp.' },
    { key: 'online-event', q: 'How do I attend an online event?', a: 'Register as usual. From 15 minutes before the start, open the event and press Check in and join: it checks you in and opens the meeting. After the end time, come back to the event page and press Check out, so the event counts on your profile. On an event that is both in person and online, you choose Online when you register.', link: { href: '/events/going', label: 'Open My events' } },
    { key: 'check-out-early', q: 'Why can’t I check out yet?', a: 'Check-out opens at the event’s end time, so the event counts only for people who stayed. If the session finished early, ask the organizer to press End now in their workspace: check-out then opens at once, and your event page shows the Check out button within seconds. If it runs late, the organizer can move the end time, and check-out opens at the new time.', link: { href: '/events/going', label: 'Open My events' } },
    { key: 'cancel-place', q: 'Can I cancel my place?', a: 'Yes, until you’re checked in. Open the event and press Cancel my place. If there is a waitlist, the next person gets your spot.', link: { href: '/events/going', label: 'Open My events' } },
    { key: 'waitlist', q: 'What does the waitlist mean?', a: 'The event is full. If someone cancels, the first person on the waitlist moves in and gets an email.' },
  ] },
  { title: 'Certificates', items: [
    { key: 'when-certificate', q: 'When do I get my certificate?', a: 'After the organizer finalizes attendance, usually a few days after the event. It shows on your profile and under Certificates.', link: { href: '/me/certificates', label: 'Open Certificates' } },
    { key: 'no-certificate', q: 'I attended but got no certificate', a: 'Certificates only go to people the organizer marked as attended, and only for events that offer one. Some events also ask you to scan out when you leave. If you think it’s a mistake, ask us below.', link: { href: '/me/certificates', label: 'Open Certificates' } },
    { key: 'certificate-name', q: 'The name on my certificate is wrong', a: 'Set the name you want printed in Settings, under Name on certificates, before the event ends. For a certificate already issued, ask the organizer to reissue it.', link: { href: '/me/edit', label: 'Open Settings' } },
    { key: 'check-certificate', q: 'How can someone check my certificate?', a: 'Share its link, or give them its ID, which starts with KTV- or GLD-. Anyone can check it on the Certificates page without logging in, or paste the ID into Ask Kintriva.', link: { href: '/certificates', label: 'Check a certificate' } },
  ] },
  { title: 'Events on another site', items: [
    { key: 'registration-on-luma', q: 'Why does an event say Registration on Luma?', a: 'The organizer runs registration and check-in on another site, like Luma or Eventbrite. Press Register here too, so we can count it for you, and it opens that site.' },
    { key: 'other-site-counts', q: 'Will it still count on my profile?', a: 'Yes, when the organizer brings the attendance list over after the event. Your stamp and any certificate follow.', link: { href: '/me', label: 'Open my profile' } },
    { key: 'other-site-email', q: 'Which email should I use?', a: 'Use the same email on both sites. That is how we match you to the attendance list.' },
  ] },
  { title: 'Communities', items: [
    { key: 'join-community', q: 'How do I join a community?', a: 'Open the community and press Join. Some communities approve new members first.', link: { href: '/communities', label: 'Open Communities' } },
    { key: 'leave-community', q: 'How do I leave a community?', a: 'Open the community, press Joined, then Leave community.', link: { href: '/communities', label: 'Open Communities' } },
    { key: 'start-community', q: 'How do I start a community?', a: 'Open Communities and choose Request to create one. Our team checks each new community once. After that you can run events with no more approval.', link: { href: '/communities', label: 'Open Communities' } },
    { key: 'campus-chapter', q: 'How do I set up a campus chapter of an organization?', a: 'When you request the community, choose A campus chapter, name the organization and verify your school email from that school. Once it is approved, open Settings and add your program email, the one the organization gave you as a lead or ambassador, then confirm the code we send. A reviewer checks both emails before the organization’s name and logo show on your page and events.', link: { href: '/communities/request', label: 'Request a community' } },
    { key: 'chapter-one-per-school', q: 'Can two chapters of the same organization be at one school?', a: 'No. Only one chapter of an organization can be verified at each school. If one is already verified, yours carries on as a club of its own.' },
    { key: 'chapter-lead-title', q: 'Why does my chapter page say Owner, not Campus lead?', a: 'Your lead title and the organization show once a reviewer verifies your chapter. Until then you show as the owner, and the community works as a club of its own.', link: { href: '/communities', label: 'Open Communities' } },
  ] },
  { title: 'Running an event', items: [
    { key: 'create-event', q: 'How do I create an event?', a: 'Press the + button, or Create on a computer, and follow the steps. You can save a draft and publish later.', link: { href: '/events/new', label: 'Create an event' } },
    { key: 'event-hosts', q: 'How do I add a chief host, host or co-host?', a: 'In your event’s workspace, open Team, then Hosts. Pick Chief host, Host or Co-host and type their name. If they are on Kintriva, add their handle so their name links to their profile. They show under Hosted by on the event page, and it doesn’t let them manage the event.', link: { href: '/events/hosting', label: 'Open Organize' } },
    { key: 'run-online-event', q: 'How do I run an online event?', a: 'When you create the event, choose Online, or Both, and paste the meeting link. Attendees only see the link when they press Check in and join, from 15 minutes before the start. After the end time they check out on the event page. If some forget, open the workspace after the event and press Check out everyone online, then finalize.', link: { href: '/events/new', label: 'Create an event' } },
    { key: 'end-early-late', q: 'My event finished early or is running late. What do I do?', a: 'Open the event’s workspace while it is running. Finished early? Press End now: the end time becomes now and everyone can check out straight away. Running late? Press Extend and add 5 to 240 minutes, so nobody is asked to check out while it is still going. Extend works only before the first person checks out, because after that the end time is locked. If you do neither, check-out opens at the posted end time, and attendance finalizes by itself 24 hours after the end.', link: { href: '/events/hosting', label: 'Open Organize' } },
    { key: 'add-helpers', q: 'How do I add helpers for the door?', a: 'In your event’s workspace, open Team and add people with their duty. Helpers can scan passes and get their own stamp.', link: { href: '/events/hosting', label: 'Open Organize' } },
    { key: 'bring-attendance', q: 'My event runs on Luma. How do I bring attendance over?', a: 'After the event, export the attendance list from Luma, or any site, as a CSV file with an email column. Upload it in your event’s workspace, then finalize.', link: { href: '/events/hosting', label: 'Open Organize' } },
    { key: 'event-report', q: 'How do I download the event report?', a: 'In your event’s workspace, press Download report and choose CSV or PDF.', link: { href: '/events/hosting', label: 'Open Organize' } },
  ] },
  { title: 'Account and privacy', items: [
    { key: 'who-sees-profile', q: 'Who can see my profile?', a: 'Anyone with the link, unless you change it. In Settings you can hide your school, stamps or certificates, or make your profile private.', link: { href: '/me/edit', label: 'Open Settings' } },
    { key: 'profile-links', q: 'Can I add links to my profile?', a: 'Yes. Add up to five, like LinkedIn or GitHub, in Settings under Links.', link: { href: '/me/edit', label: 'Open Settings' } },
    { key: 'data-delete', q: 'How do I get my data or delete my account?', a: 'Open Settings, then Your data. You can download a copy of everything Kintriva keeps about you, or delete your account.', link: { href: '/me/edit', label: 'Open Settings' } },
  ] },
];
