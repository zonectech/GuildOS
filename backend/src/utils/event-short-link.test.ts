import { describe, expect, it } from 'vitest';
import { eventSharePath, eventShortCode } from './event-short-link';
import { isNewSitePage } from './site-link';

describe('short event links', () => {
  it('uses the tag at the end of the address', () => {
    expect(eventShortCode('notion-new-year-event-lagos-7893d3c3')).toBe('7893d3c3');
    expect(eventSharePath('notion-new-year-event-lagos-7893d3c3')).toBe('/e/7893d3c3');
  });
  it('keeps the full address when there is no tag', () => {
    expect(eventShortCode('sample-portfolio-review')).toBe('');
    expect(eventSharePath('sample-portfolio-review')).toBe('/events/sample-portfolio-review');
    expect(eventShortCode('7893d3c3')).toBe('');
    expect(eventShortCode('talk-7893D3C3')).toBe('');
  });
  it('sends short links to the new site', () => {
    expect(isNewSitePage('/e/7893d3c3')).toBe(true);
    expect(isNewSitePage('/e/notacode')).toBe(false);
    expect(isNewSitePage('/c/design-circle-futminna')).toBe(true);
    expect(isNewSitePage('/c/08c51b78')).toBe(true);
  });
});
