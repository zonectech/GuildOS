import { createCanvas } from '@napi-rs/canvas';
import { config } from '../../config';
import { CertificateModel } from '../../models/certificate.model';
import { CommunityModel } from '../../models/community.model';
import { EventFeedbackModel } from '../../models/event-feedback.model';
import { EventRegistrationModel } from '../../models/event-registration.model';
import { authStore } from '../../store/auth-store';
import { registerFonts } from '../certificate-render.service';
import { buildImagePdf } from '../pdf/simple-pdf';
import { requireEventManager } from './event-shared';

/** People who hold a place (not cancelled, rejected or still waiting). */
const HOLDS_PLACE = ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE', 'NO_SHOW'];
const ATTENDED = ['CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'PARTIAL_ATTENDANCE'];

const STATUS_LABEL: Record<string, string> = {
  PENDING_APPROVAL: 'Awaiting approval', CONFIRMED: 'Registered', WAITLISTED: 'Waitlisted', CHECKED_IN: 'Checked in',
  CHECKED_OUT: 'Checked out', COMPLETED: 'Attended', PARTIAL_ATTENDANCE: 'Left early', CANCELLED: 'Cancelled',
  REJECTED: 'Declined', NO_SHOW: 'Did not come',
};

type Row = {
  name: string; email: string; school: string; department: string; role: string; status: string; statusCode: string;
  registeredAt: Date | null; checkInAt: Date | null; checkOutAt: Date | null; minutes: number | null;
  certificate: string; answers: Map<string, string>;
};

function fmt(d: Date | null | undefined, tz: string) {
  if (!d) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d));
}

/** Spreadsheet apps run a cell that starts with = + - @ as a formula, so those get a leading quote. */
function cell(value: unknown) {
  let s = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function collect(eventId: string, actorId: string) {
  const event = await requireEventManager(eventId, actorId) as any;
  const tz = String(event.timezone || 'Africa/Lagos');
  const [regs, certs, feedback, community] = await Promise.all([
    EventRegistrationModel.find({ eventId }).sort({ registeredAt: 1 }).lean(),
    CertificateModel.find({ eventId, status: 'VERIFIED' }).select('userId registrationId serial').lean(),
    EventFeedbackModel.find({ eventId }).select('rating').lean(),
    CommunityModel.findById(event.communityId).select('name').lean(),
  ]);
  const users = await authStore.getPublicUsersByIds([...new Set(regs.map((r: any) => String(r.userId)))]);
  const certBy = new Map<string, string>();
  for (const c of certs as any[]) {
    if (c.registrationId) certBy.set(`r:${c.registrationId}`, c.serial);
    if (c.userId) certBy.set(`u:${c.userId}`, c.serial);
  }
  const labels: string[] = [];
  const rows: Row[] = (regs as any[]).map((r) => {
    const u = users.get(String(r.userId));
    const answers = new Map<string, string>();
    for (const a of r.answers ?? []) {
      if (!a?.label) continue;
      if (!labels.includes(a.label)) labels.push(a.label);
      answers.set(a.label, String(a.value ?? ''));
    }
    return {
      name: u?.fullName ?? '', email: u?.email ?? '',
      school: u?.profile?.university ?? '', department: u?.profile?.department ?? '',
      role: r.registrationType === 'TEAM' ? 'Event team' : 'Attendee',
      status: STATUS_LABEL[r.status] ?? r.status, statusCode: r.status,
      registeredAt: r.registeredAt ?? r.createdAt ?? null, checkInAt: r.checkInAt ?? null, checkOutAt: r.checkOutAt ?? null,
      minutes: typeof r.attendanceMinutes === 'number' ? r.attendanceMinutes : null,
      certificate: certBy.get(`r:${r._id}`) ?? certBy.get(`u:${r.userId}`) ?? '',
      answers,
    };
  });
  const ratings = (feedback as any[]).map((f) => Number(f.rating)).filter((n) => n >= 1 && n <= 5);
  return { event, tz, rows, labels, ratings, communityName: (community as any)?.name ?? '' };
}

function fileBase(title: string) {
  return (title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'event') + '-report';
}

/** Every person on the event, one row each, with their answers and attendance. Organizers only. */
export async function eventReportCsv(eventId: string, actorId: string) {
  const { event, tz, rows, labels } = await collect(eventId, actorId);
  const head = ['Name', 'Email', 'School', 'Department', 'Role', 'Status', 'Registered', 'Checked in', 'Checked out', 'Minutes attended', 'Certificate ID', ...labels];
  const lines = [head.map(cell).join(',')];
  for (const r of rows) {
    lines.push([r.name, r.email, r.school, r.department, r.role, r.status, fmt(r.registeredAt, tz), fmt(r.checkInAt, tz), fmt(r.checkOutAt, tz),
      r.minutes ?? '', r.certificate, ...labels.map((l) => r.answers.get(l) ?? '')].map(cell).join(','));
  }
  // A byte-order mark so Excel opens names with accents correctly.
  return { filename: `${fileBase(event.title)}.csv`, csv: `\uFEFF${lines.join('\r\n')}\r\n` };
}

function top(values: string[], n: number) {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

/** A one-page summary a club can send to a sponsor or its faculty: totals only, no names. */
export async function eventReportPdf(eventId: string, actorId: string) {
  const { event, tz, rows, ratings, communityName } = await collect(eventId, actorId);
  const people = rows.filter((r) => r.role === 'Attendee');
  const holding = people.filter((r) => HOLDS_PLACE.includes(r.statusCode));
  const came = people.filter((r) => ATTENDED.includes(r.statusCode) || r.checkInAt);
  const stayed = came.filter((r) => r.checkOutAt);
  const waitlisted = people.filter((r) => r.statusCode === 'WAITLISTED').length;
  const team = rows.filter((r) => r.role === 'Event team').length;
  const certs = rows.filter((r) => r.certificate).length;
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
  const avg = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : '';

  registerFonts();
  const W = 1240, H = 1754;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  const SANS = 'KtvSans, "Helvetica Neue", Arial, sans-serif';
  const DISPLAY = 'KtvDisplay, "Helvetica Neue", Arial, sans-serif';
  g.fillStyle = '#F8F7F0'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#190A38'; g.fillRect(0, 0, W, 300);
  g.fillStyle = '#CFE86A'; g.font = `700 26px ${SANS}`; g.fillText('EVENT REPORT', 90, 90);
  g.fillStyle = '#F8F7F0'; g.font = `900 58px ${DISPLAY}`;
  const title = String(event.title);
  const lines: string[] = [];
  let line = '';
  for (const w of title.split(/\s+/)) {
    const next = line ? `${line} ${w}` : w;
    if (line && g.measureText(next).width > W - 180) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, 2);
  if (lines.length > 2) shown[1] = `${shown[1]}…`;
  shown.forEach((l, i) => g.fillText(l, 90, 165 + i * 64));
  g.font = `400 26px ${SANS}`; g.fillStyle = '#DCD3F2';
  const where = event.mode === 'VIRTUAL' ? 'Online' : String(event.venue || '');
  g.fillText([fmt(event.startDate, tz), where].filter(Boolean).join(' · ').slice(0, 90), 90, 265);

  g.fillStyle = '#5A4A7A'; g.font = `600 26px ${SANS}`; g.fillText(communityName ? `Hosted by ${communityName}` : '', 90, 360);

  const tiles: [string, string, string][] = [
    [String(holding.length), 'Registered', waitlisted ? `${waitlisted} on the waitlist` : event.capacity ? `of ${event.capacity} places` : ''],
    [String(came.length), 'Came', `${pct(came.length, holding.length)} of those registered`],
    [String(stayed.length), 'Stayed to the end', `${pct(stayed.length, came.length)} of those who came`],
    [String(certs), 'Certificates issued', team ? `${team} on the event team` : ''],
  ];
  const tw = (W - 180 - 40) / 2, th = 210;
  tiles.forEach(([big, label, sub], i) => {
    const x = 90 + (i % 2) * (tw + 40), ty = 410 + Math.floor(i / 2) * (th + 30);
    g.strokeStyle = '#190A38'; g.lineWidth = 3; g.strokeRect(x, ty, tw, th);
    g.fillStyle = '#3D1D7D'; g.font = `900 84px ${DISPLAY}`; g.fillText(big, x + 32, ty + 105);
    g.fillStyle = '#190A38'; g.font = `700 28px ${SANS}`; g.fillText(label, x + 32, ty + 152);
    g.fillStyle = '#5A4A7A'; g.font = `400 22px ${SANS}`; g.fillText(sub, x + 32, ty + 186);
  });

  let yy = 940;
  const section = (heading: string) => {
    g.fillStyle = '#190A38'; g.font = `700 30px ${SANS}`; g.fillText(heading, 90, yy);
    g.fillStyle = '#190A38'; g.fillRect(90, yy + 16, W - 180, 2); yy += 66;
  };
  const rowLine = (label: string, value: string) => {
    g.fillStyle = '#190A38'; g.font = `400 26px ${SANS}`;
    let l = label; while (g.measureText(l).width > W - 360 && l.length > 4) l = `${l.slice(0, -2)}`;
    g.fillText(l === label ? l : `${l}…`, 90, yy);
    g.font = `700 26px ${SANS}`; const vw = g.measureText(value).width; g.fillText(value, W - 90 - vw, yy); yy += 46;
  };
  section('Rating');
  rowLine(avg ? `Average from ${ratings.length} rating${ratings.length === 1 ? '' : 's'}` : 'No ratings yet', avg ? `${avg} / 5` : '–');
  yy += 30;
  const schools = top(holding.map((r) => r.school), 5);
  if (schools.length) { section('Schools'); for (const [s, n] of schools) rowLine(s, String(n)); yy += 30; }
  const depts = top(holding.map((r) => r.department), 5);
  if (depts.length && yy < H - 320) { section('Departments'); for (const [d, n] of depts) { if (yy > H - 140) break; rowLine(d, String(n)); } }

  g.fillStyle = '#5A4A7A'; g.font = `400 20px ${SANS}`;
  g.fillText(`Made with ${config.brandName} on ${fmt(new Date(), tz)} (${tz}). Counts come from door scans and the organizer's records.`, 90, H - 70);

  const jpeg = canvas.toBuffer('image/jpeg', 90);
  const pdf = buildImagePdf({
    jpeg, width: W, height: H,
    info: { title: `Event report: ${title}`, author: communityName || config.brandName, subject: `Attendance summary for ${title}`, keywords: 'event report', creator: config.brandName },
  });
  return { filename: `${fileBase(title)}.pdf`, pdf };
}
