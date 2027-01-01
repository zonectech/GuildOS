import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rankHelp } from '../services/help-ask.service';

describe('help answers', () => {
  it('match the help center copy in web2, so Ask Kintriva and the page say the same thing', () => {
    const web = resolve(__dirname, '../../../web2/lib/help.ts');
    const mine = readFileSync(resolve(__dirname, 'help.ts'), 'utf8').split('\n').slice(1).join('\n');
    expect(mine).toBe(readFileSync(web, 'utf8'));
  });
  it('finds the right answer for common questions', () => {
    expect(rankHelp('my certificate is not showing')[0].a.key).toMatch(/certificate/);
    expect(rankHelp('event says registration on luma')[0].a.key).toBe('registration-on-luma');
    expect(rankHelp('where is my pass')[0].a.key).toBe('where-pass');
    expect(rankHelp('how do I set up a campus chapter')[0].a.key).toBe('campus-chapter');
    expect(rankHelp('add a chief host to my event')[0].a.key).toBe('event-hosts');
    expect(rankHelp('two chapters same organization one school')[0].a.key).toBe('chapter-one-per-school');
  });
});
