import { createHmac } from 'node:crypto';
import { siteLink } from '../utils/site-link';
import { config } from '../config';
import { CertificateModel } from '../models/certificate.model';
import { CommunityModel } from '../models/community.model';
import { buildCertificatePdf, buildSimpleTextPdf } from './pdf/simple-pdf';
import { renderCertificateJpeg, renderCertificatePreviewJpeg, type CertificateRenderInput } from './certificate-render.service';

function effectiveStatus(input: { status?: string | null; expiresAt?: Date | null }) {
  if (input.status === 'REVOKED') return 'REVOKED';
  if (input.status === 'INVALID') return 'INVALID';
  if (input.status === 'EXPIRED') return 'EXPIRED';
  if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) return 'EXPIRED';
  return 'VERIFIED';
}

function certificateTypeLabel(type: string) {
  switch (type) {
    case 'COMPLETION': return 'Certificate of Completion';
    case 'LEADERSHIP': return 'Certificate of Leadership';
    case 'VOLUNTEER': return 'Certificate of Volunteering';
    default: return 'Certificate of Attendance';
  }
}

function buildSignature(payload: string) {
  const key = config.jwtSecret || 'guildos-dev-signing-key';
  return createHmac('sha256', key).update(payload).digest('hex');
}

type CertificateDoc = NonNullable<Awaited<ReturnType<typeof loadCertificate>>>;

function loadCertificate(serial: string) {
  return CertificateModel.findOne({ serial }).lean();
}

/** Everything the drawing needs, taken from a stored certificate. */
async function renderInputFor(certificate: CertificateDoc, status: string): Promise<CertificateRenderInput> {
  const community = certificate.communityId
    ? await CommunityModel.findById(certificate.communityId).select('logo').lean().catch(() => null)
    : null;
  return {
    serial: certificate.serial,
    status,
    attendeeName: certificate.attendeeName,
    eventTitle: certificate.eventTitle,
    communityName: certificate.communityName,
    university: certificate.university ?? '',
    type: certificate.type ?? 'ATTENDANCE',
    sectionName: certificate.sectionName ?? '',
    eventDate: certificate.eventDate ?? null,
    issuedAt: certificate.issuedAt ?? null,
    verificationUrl: siteLink(`/certificates/${encodeURIComponent(certificate.serial)}`),
    attendanceEvidence: certificate.attendanceEvidence ?? 'GUILDOS',
    mode: certificate.mode ?? 'STANDARD',
    templateImage: certificate.templateImage ?? '',
    namePlacement: certificate.namePlacement ?? null,
    qrBox: certificate.qrBox ?? null,
    signatureBox: certificate.signatureBox ?? null,
    content: certificate.content ?? null,
    communityLogo: (community as { logo?: string } | null)?.logo ?? '',
    brandName: config.brandName,
  };
}

/** The certificate as a lighter picture, for its public page. */
// Drawing is heavy, so a picture is kept for five minutes; a revoked certificate shows as not valid after that.
const previewCache = new Map<string, { at: number; picture: { jpeg: Buffer; width: number; height: number } }>();

export async function renderCertificatePreview(serial: string) {
  const hit = previewCache.get(serial);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.picture;
  const certificate = await loadCertificate(serial);
  if (!certificate) throw new Error('Certificate not found');
  const picture = await renderCertificatePreviewJpeg(await renderInputFor(certificate, effectiveStatus(certificate)));
  if (previewCache.size >= 50) previewCache.delete(previewCache.keys().next().value as string);
  previewCache.set(serial, { at: Date.now(), picture });
  return picture;
}

export async function generateSignedCertificatePdf(serial: string) {
  const certificate = await loadCertificate(serial);
  if (!certificate) {
    throw new Error('Certificate not found');
  }
  const status = effectiveStatus(certificate);
  const issuedAtIso = certificate.issuedAt ? new Date(certificate.issuedAt).toISOString() : '';
  const payload = [
    certificate.serial,
    certificate.attendeeName,
    certificate.eventTitle,
    certificate.communityName,
    certificate.type,
    status,
    issuedAtIso,
  ].join('|');
  const signature = buildSignature(payload);

  const lines = [
    `Recipient: ${certificate.attendeeName}`,
    `Award: ${certificateTypeLabel(certificate.type ?? 'ATTENDANCE')}`,
    `Event: ${certificate.eventTitle}`,
    certificate.sectionName ? `Section: ${certificate.sectionName}` : '',
    `Issuer: ${certificate.communityName}`,
    `Status: ${status}`,
    `Serial: ${certificate.serial}`,
    certificate.university ? `University: ${certificate.university}` : '',
    issuedAtIso ? `Issued: ${new Date(issuedAtIso).toLocaleString('en-NG')}` : '',
    certificate.expiresAt ? `Expires: ${new Date(certificate.expiresAt).toLocaleString('en-NG')}` : '',
    certificate.revokeReason ? `Revoke reason: ${certificate.revokeReason}` : '',
    certificate.invalidationReason ? `Invalidation reason: ${certificate.invalidationReason}` : '',
    '',
    'Cryptographic attestation',
    `Signature algorithm: HMAC-SHA256`,
    `Signature payload: ${payload}`,
    `Signature: ${signature}`,
    '',
    `Verify online: ${siteLink(`/certificates/${encodeURIComponent(certificate.serial)}`)}`,
  ].filter(Boolean);

  // Page one is the certificate itself (the organizer's artwork or the Kintriva design); page two
  // keeps the signed record, so the file can still be checked offline.
  const picture = await renderCertificateJpeg(await renderInputFor(certificate, status)).catch(() => null);
  const record = { title: `${config.brandName} Signed Certificate Record`, lines, footer: `${config.brandName} · ${certificate.serial}` };
  // If drawing fails for any reason, the signed record alone still downloads.
  const checkUrl = siteLink(`/certificates/${encodeURIComponent(certificate.serial)}`);
  const info = {
    title: `${certificateTypeLabel(certificate.type ?? 'ATTENDANCE')}: ${certificate.attendeeName}`,
    author: certificate.communityName,
    subject: `${certificate.eventTitle}. Certificate ID ${certificate.serial}. Check it at ${checkUrl}`,
    keywords: `${certificate.serial}; signature ${signature}`,
    creator: config.brandName,
  };
  const pdf = picture ? buildCertificatePdf({ ...picture, ...record, info }) : buildSimpleTextPdf(record);

  return {
    filename: `certificate-${certificate.serial}.pdf`,
    pdf,
    status,
    signature,
  };
}
