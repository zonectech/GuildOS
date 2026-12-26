import { config } from '../config';
import { autoOpenCheckIn, finalizeDueEvents } from './event.service';
import { notifyOrganizersToReviewAttendance } from './event-notification.service';

let running = false;

export function startEventFinalizeScheduler(intervalMs = config.eventFinalizeIntervalMs) {
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const reminded = await notifyOrganizersToReviewAttendance().catch((error) => { console.warn('[Kintriva] finalize reminders failed:', error instanceof Error ? error.message : error); return 0; });
      if (reminded) console.log(`[Kintriva] Asked organizers to review attendance for ${reminded} event(s)`);
      const count = await finalizeDueEvents();
      if (count) {
        console.log(`[Kintriva] Finalized attendance for ${count} event(s)`);
      }
    } catch (error) {
      console.warn('[Kintriva] finalize sweep failed:', error instanceof Error ? error.message : error);
    } finally {
      running = false;
    }
  };

  setTimeout(() => void tick(), 20_000);
  const handle = setInterval(() => void tick(), intervalMs);
  if (typeof handle.unref === 'function') handle.unref();
  console.log(`[Kintriva] Event finalize scheduler started (every ${Math.round(intervalMs / 60000)} min)`);
  return handle;
}

let opening = false;

/** Opens check-in 30 minutes before each event starts. Runs every 5 minutes so the lead time holds. */
export function startAutoCheckInScheduler(intervalMs = 5 * 60_000) {
  const tick = async () => {
    if (opening) return;
    opening = true;
    try {
      const opened = await autoOpenCheckIn();
      if (opened) console.log(`[Kintriva] Opened check-in for ${opened} event(s)`);
    } catch (error) {
      console.warn('[Kintriva] auto check-in failed:', error instanceof Error ? error.message : error);
    } finally {
      opening = false;
    }
  };

  setTimeout(() => void tick(), 15_000);
  const handle = setInterval(() => void tick(), intervalMs);
  if (typeof handle.unref === 'function') handle.unref();
  return handle;
}
