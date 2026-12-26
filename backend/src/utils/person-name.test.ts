import { describe, expect, it } from 'vitest';
import { tidyName, usernameBase } from './person-name';

describe('tidyName', () => {
  it('capitalizes names typed in small letters', () => {
    expect(tidyName('kolawole  abubakar ')).toBe('Kolawole Abubakar');
    expect(tidyName("o'neil ade-bayo")).toBe("O'Neil Ade-Bayo");
  });
  it('keeps names typed with their own capitals', () => {
    expect(tidyName('AJ McDonald')).toBe('AJ McDonald');
  });
});

describe('usernameBase', () => {
  it('turns a name into letters, numbers and underscores', () => {
    expect(usernameBase('Kolawole Abubakar')).toBe('kolawole_abubakar');
    expect(usernameBase('Kolawole Abubakar Abiodun')).toBe('kolawole_abubakar');
    expect(usernameBase('Abcdefghijklmnopqrstuvwxyzab Lee')).toBe('abcdefghijklmnopqrstuvwx');
    expect(usernameBase('Chídí Ọ̀kọ̀')).toBe('chidi_oko');
  });
  it('is always 3 to 24 characters', () => {
    expect(usernameBase('Al').length).toBeGreaterThanOrEqual(3);
    expect(usernameBase('!!').length).toBeGreaterThanOrEqual(3);
    expect(usernameBase('a'.repeat(60)).length).toBeLessThanOrEqual(24);
  });
});
