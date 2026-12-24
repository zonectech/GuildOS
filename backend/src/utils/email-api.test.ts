import { describe, it, expect, vi, afterEach } from 'vitest';
vi.mock('../config', () => ({ config: { smtpHost: '', brevoApiKey: 'test-key', emailFrom: 'Kintriva <hello@kintriva.test>', frontendUrl: 'https://kintriva.test', brandName: 'Kintriva', resetTokenTtlMs: 1800000 } }));
import { parseSender, sendEmail } from './email';

afterEach(() => { vi.unstubAllGlobals(); });

describe('email over the Brevo API', () => {
  it('reads a sender name and address', () => {
    expect(parseSender('Kintriva <hello@kintriva.test>')).toEqual({ name: 'Kintriva', email: 'hello@kintriva.test' });
    expect(parseSender('hello@kintriva.test')).toEqual({ email: 'hello@kintriva.test' });
  });

  it('posts the message with the key, sender, files and unsubscribe header', async () => {
    const fetchMock = vi.fn(async () => new Response('{"messageId":"1"}', { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    await sendEmail('student@example.com', { subject: 'Hi', text: 'Hi', html: '<p>Hi</p>', unsubscribeUrl: 'https://kintriva.test/u' }, [{ filename: 'c.pdf', content: Buffer.from('pdf') }]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((init.headers as Record<string, string>)['api-key']).toBe('test-key');
    const body = JSON.parse(String(init.body));
    expect(body.sender).toEqual({ name: 'Kintriva', email: 'hello@kintriva.test' });
    expect(body.to).toEqual([{ email: 'student@example.com' }]);
    expect(body.attachment).toEqual([{ name: 'c.pdf', content: Buffer.from('pdf').toString('base64') }]);
    expect(body.headers['List-Unsubscribe']).toBe('<https://kintriva.test/u>');
  });

  it('fails loudly when the provider refuses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('sender not verified', { status: 400 })));
    await expect(sendEmail('student@example.com', { subject: 'Hi', text: 'Hi', html: 'Hi' })).rejects.toThrow(/refused the message \(400\)/);
  });
});
