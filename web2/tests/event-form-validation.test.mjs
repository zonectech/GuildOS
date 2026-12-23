import test from 'node:test';
import assert from 'node:assert/strict';
import { eventFormProblems } from '../lib/event-form-validation.ts';

const draft = { title: 'Campus event', type: 'WORKSHOP', typeLabel: '', description: 'A helpful campus event for students.', startDate: '2030-01-02T10:00:00Z', endDate: '2030-01-02T12:00:00Z', mode: 'PHYSICAL', venue: 'Main hall', meetingLink: '', attendanceSource: 'GUILDOS', partnerRegistrationUrl: '' };
const options = { now: Date.parse('2030-01-01T00:00:00Z') };

test('validates new and edited event details, including invalid dates', () => {
  assert.deepEqual(eventFormProblems(draft, options), []);
  assert.ok(eventFormProblems({ ...draft, venue: '', endDate: draft.startDate }, options).some((p) => p.message === 'Add the venue'));
  assert.ok(eventFormProblems({ ...draft, endDate: 'invalid' }, options).some((p) => p.message.includes('valid start')));
});

test('allows an unchanged past start while editing a live event, but not a changed past start', () => {
  const past = { ...draft, startDate: '2029-12-01T10:00:00Z' };
  assert.equal(eventFormProblems(past, { ...options, originalStart: past.startDate }).some((p) => p.message.includes('future')), false);
  assert.equal(eventFormProblems(past, { ...options, originalStart: draft.startDate }).some((p) => p.message.includes('future')), true);
});

test('points registration and external-link errors to the join step', () => {
  const problems = eventFormProblems({ ...draft, attendanceSource: 'EXTERNAL' }, { ...options, questionError: 'Fix questions' });
  assert.deepEqual(problems.map((p) => p.step), [1, 1]);
});