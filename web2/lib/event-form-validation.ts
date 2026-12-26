import type { EventDraft } from './api/host';

export type EventFormProblem = { message: string; step: 0 | 1 | 2 };

/** Drafts can be incomplete, but publishing and saving a published event require valid details. */
export function eventFormProblems(draft: EventDraft, options: { questionError?: string; originalStart?: string; now?: number } = {}): EventFormProblem[] {
  const problems: EventFormProblem[] = [];
  const add = (condition: boolean, message: string, step: 0 | 1 | 2 = 0) => { if (condition) problems.push({ message, step }); };
  const start = Date.parse(draft.startDate);
  const end = Date.parse(draft.endDate);
  const originalStart = options.originalStart ? Date.parse(options.originalStart) : NaN;
  add(Boolean(options.questionError), options.questionError ?? '', 1);
  add(draft.title.trim().length < 3, 'Add a title');
  add(draft.type === 'OTHER' && draft.typeLabel.trim().length < 2, 'Type what kind of event it is');
  add(draft.description.trim().length < 20, 'Write a description (a few sentences)');
  add(!Number.isFinite(start) || !Number.isFinite(end), 'Choose a valid start and end time');
  add(Number.isFinite(start) && Number.isFinite(end) && end <= start, 'The end must be after the start');
  add(Number.isFinite(start) && start < (options.now ?? Date.now()) && start !== originalStart, 'Pick a start time in the future');
  add(draft.mode !== 'VIRTUAL' && !draft.venue.trim(), 'Add the venue');
  add(draft.mode !== 'PHYSICAL' && !draft.meetingLink.trim(), 'Add the online link');
  add(draft.attendanceSource === 'EXTERNAL' && !/^https:\/\//.test(draft.partnerRegistrationUrl), 'Add the official registration link (https://)', 1);
  add(draft.certificateEnabled && draft.attendanceSource !== 'EXTERNAL' && draft.certificateMode === 'CUSTOM' && draft.certificateAudience === 'TEAM' && !draft.certificateTeamTemplate, 'Upload the event team\u2019s certificate artwork, or switch to the Kintriva design', 2);
  add(draft.certificateEnabled && draft.attendanceSource !== 'EXTERNAL' && draft.certificateMode === 'CUSTOM' && draft.certificateAudience !== 'TEAM' && !draft.certificateTemplate, 'Upload your certificate artwork, or switch to the Kintriva design', 2);
  return problems;
}