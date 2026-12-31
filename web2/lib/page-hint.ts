/**
 * Where the person is inside a page (a wizard step or a tab), so Ask Kintriva can answer for that screen.
 * Pages set it as it changes and clear it when they close. Only these short labels are sent, never what they typed.
 */
import { useEffect } from 'react';

let hint = '';
export const getPageHint = () => hint;

export function usePageHint(text: string) {
  useEffect(() => { hint = text.slice(0, 80); return () => { hint = ''; }; }, [text]);
}
