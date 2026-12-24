/**
 * "kolawole  abubakar" -> "Kolawole Abubakar". Only words typed all in small letters change, so a name
 * someone wrote with its own capitals (McDonald, AJ, van der Berg written that way) stays as they typed it.
 */
export function tidyName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').split(' ')
    .map((word) => word === word.toLowerCase() ? word.replace(/(^|[-'’])(\p{Ll})/gu, (_m, lead: string, c: string) => lead + c.toUpperCase()) : word)
    .join(' ');
}

/** A first username from the name: small letters, numbers and _ only, 3 to 24 characters. */
export function usernameBase(name: string): string {
  const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24).replace(/_+$/, '');
  return base.length >= 3 ? base : `${base || 'student'}_${base ? 'kin' : ''}`.replace(/_$/, '').padEnd(3, '0');
}
