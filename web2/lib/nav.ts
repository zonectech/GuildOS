/**
 * The site's four groups, and which one a path belongs to. The top bar, the phone tab bar and each
 * page's rail all use this, so they always agree on where you are.
 *
 *   Explore   Events, Communities (and public pages: profiles, certificates)
 *   You       Going, Saved, Profile & stamps, Settings
 *   Organize  Your events, communities you run, Start a community, Requests, Review
 *   Inbox     Messages, Community inbox, Alerts, Alert settings
 */
export type Area = 'home' | 'explore' | 'you' | 'organize' | 'inbox' | 'other';

export function areaOf(path: string): Area {
  if (path === '/') return 'home';
  if (/^\/(inbox|notifications)(\/|$)/.test(path)) return 'inbox';
  if (/^\/events\/(hosting|new)(\/|$)/.test(path) || /^\/events\/[^/]+\/(edit|manage)(\/|$)/.test(path)) return 'organize';
  if (/^\/communities\/(new|request)(\/|$)/.test(path) || /^\/communities\/[^/]+\/manage(\/|$)/.test(path)) return 'organize';
  if (/^\/(review|scan)(\/|$)/.test(path)) return 'organize';
  // Onboarding is a step of its own, so no menu tab lights up on it.
  if (/^\/events\/(going|saved)(\/|$)/.test(path) || /^\/me(\/|$)/.test(path)) return 'you';
  if (/^\/(events|communities|u|certificates|cv)(\/|$)/.test(path)) return 'explore';
  return 'other';
}
