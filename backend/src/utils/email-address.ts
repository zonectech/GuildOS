/**
 * A usable email address: something@domain.ending, with no spaces. Browsers accept "name@gmail"
 * as an email, but nothing can be delivered there, so sign-up checks for a domain ending too.
 */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;

export function isValidEmail(email: string) {
  return EMAIL_PATTERN.test(email.trim());
}
