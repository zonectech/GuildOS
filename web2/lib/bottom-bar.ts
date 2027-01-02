'use client';
import { useEffect, useSyncExternalStore } from 'react';

// Pages say when they show their own bar or button at the bottom of the screen (a Save bar, a Preview
// button), so the floating Ask button steps aside instead of covering it.
let count = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Call with true while this page shows its own bottom bar. */
export function useBottomBar(active: boolean) {
  useEffect(() => {
    if (!active) return;
    count += 1; emit();
    return () => { count -= 1; emit(); };
  }, [active]);
}

/** True while any page bar is showing at the bottom. */
export function useHasBottomBar() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => count > 0,
    () => false,
  );
}
