import { describe, expect, it } from 'vitest';
import { HELP } from './help';
import { pageGuide } from './page-guides';
import { rankHelp } from '../services/help-ask.service';

const keys = new Set(HELP.flatMap((g) => g.items.map((i) => i.key)));

describe('page guides', () => {
  it('finds the right page', () => {
    expect(pageGuide('/')?.guide.name).toBe('Home');
    expect(pageGuide('/events')?.guide.name).toBe('Events list');
    expect(pageGuide('/events/new')?.guide.name).toBe('Create an event');
    expect(pageGuide('/events/going')?.guide.name).toBe('My events');
    expect(pageGuide('/events/hosting')?.guide.name).toBe('Organize');
    expect(pageGuide('/events/ai-night-ab12')?.guide.name).toBe('Event page');
    expect(pageGuide('/events/ai-night-ab12/manage')?.guide.name).toBe('Event workspace');
    expect(pageGuide('/communities/kintriva-showcase')?.guide.name).toBe('Community page');
    expect(pageGuide('/communities/request')?.guide.name).toBe('Request a community');
    expect(pageGuide('/me/edit?x=1')?.guide.name).toBe('Profile settings');
    expect(pageGuide('/nowhere/at/all')).toBeNull();
  });
  it('picks the step or tab', () => {
    expect(pageGuide('/events/new', 'step 2 of 4: How students join')?.step).toMatch(/^How students join/);
    expect(pageGuide('/events/x/manage', 'team tab')?.step).toMatch(/^Team tab/);
    expect(pageGuide('/events/x/manage', 'people tab')?.step).toMatch(/^Attendees tab/);
    expect(pageGuide('/events/new', '')?.step).toBe('');
  });
  it('only points to help answers that exist', () => {
    for (const p of ['/', '/events', '/events/new', '/events/x', '/events/x/manage', '/events/going', '/communities', '/communities/x', '/communities/x/manage', '/me', '/me/edit', '/me/certificates', '/login', '/signup', '/onboarding']) {
      for (const k of pageGuide(p)!.guide.keys) expect(keys.has(k), `${p} ${k}`).toBe(true);
    }
  });
  it('lets the page lift its own answers for a vague question', () => {
    expect(rankHelp('what do I do next', 5, ['add-helpers']).map((x) => x.a.key)).toContain('add-helpers');
  });
});
