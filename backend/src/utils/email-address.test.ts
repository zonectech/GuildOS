import { describe, expect, it } from 'vitest';
import { isValidEmail } from './email-address';

describe('isValidEmail', () => {
  it('accepts ordinary addresses', () => {
    expect(isValidEmail('student@gmail.com')).toBe(true);
    expect(isValidEmail('a.b+events@st.futminna.edu.ng')).toBe(true);
    expect(isValidEmail('  spaced@gmail.com  ')).toBe(true);
  });

  it('rejects addresses with no domain ending', () => {
    expect(isValidEmail('student@gmail')).toBe(false);
    expect(isValidEmail('student@gmail.')).toBe(false);
    expect(isValidEmail('student@gmail.c')).toBe(false);
  });

  it('rejects malformed addresses', () => {
    expect(isValidEmail('')).toBe(false);
    expect(isValidEmail('no-at-sign.com')).toBe(false);
    expect(isValidEmail('two@@gmail.com')).toBe(false);
    expect(isValidEmail('has space@gmail.com')).toBe(false);
  });
});
