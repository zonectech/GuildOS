import { describe, expect, it } from 'vitest';
import { welcomeEmailTemplate } from './email';

describe('welcome email for Google sign-ups', () => {
  it('greets by first name and points to events, communities and setting a password', () => {
    const t = welcomeEmailTemplate('Amina Bello');
    expect(t.subject).toMatch(/^Welcome to /);
    expect(t.text).toContain('Hi Amina');
    expect(t.text).toContain('/events');
    expect(t.text).toContain('/communities');
    expect(t.html).toContain('Find your first event');
    expect(t.text).toContain('set one in Settings');
  });
});
