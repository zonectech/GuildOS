import { describe, expect, it } from 'vitest';
import { verificationEmailTemplate, welcomeEmailTemplate } from './email';

describe('welcome email', () => {
  it('greets by first name and points to events and communities', () => {
    const t = welcomeEmailTemplate('Amina Bello');
    expect(t.subject).toMatch(/^Welcome to /);
    expect(t.text).toContain('Hi Amina');
    expect(t.text).toContain('/events');
    expect(t.text).toContain('/communities');
    expect(t.html).toContain('Find your first event');
    expect(t.text).not.toContain('Google');
  });

  it('mentions setting a password only for Google sign-ups', () => {
    const t = welcomeEmailTemplate('Amina Bello', { viaGoogle: true });
    expect(t.text).toContain('set one in Settings');
    expect(t.html).toContain('set one in Settings');
  });

  it('keeps the confirm email to confirming, not welcoming', () => {
    const t = verificationEmailTemplate('Amina Bello', 'https://example.org/verify');
    expect(t.subject).toMatch(/^Confirm your /);
    expect(t.html).toContain('Confirm my email');
    expect(t.text).not.toMatch(/Welcome/);
    expect(t.html).not.toMatch(/Welcome/);
  });
});
