/**
 * LinkedIn's "Add to profile" link for a certificate: it opens LinkedIn's Licenses & certifications
 * form already filled in, with the certificate's ID and its Kintriva page, so anyone who sees it on
 * the profile can click through and check it. Nothing is sent to LinkedIn until the person saves.
 */
export function linkedInAddUrl(c: { name: string; organization: string; issuedAt?: string | null; serial: string; url: string }) {
  const params = new URLSearchParams({ startTask: 'CERTIFICATION_NAME', name: c.name, organizationName: c.organization, certId: c.serial, certUrl: c.url });
  const issued = c.issuedAt ? new Date(c.issuedAt) : null;
  if (issued && !Number.isNaN(issued.getTime())) {
    params.set('issueYear', String(issued.getFullYear()));
    params.set('issueMonth', String(issued.getMonth() + 1));
  }
  return `https://www.linkedin.com/profile/add?${params.toString()}`;
}

/** A certificate ID from whatever was pasted: the ID itself or a link to its page. */
export function certificateIdFrom(input: string) {
  const text = input.trim();
  const fromLink = /\/certificates\/([A-Za-z0-9-]+)/.exec(text);
  const id = (fromLink ? fromLink[1] : text).replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9][A-Z0-9-]{3,40}$/.test(id) ? id : '';
}
