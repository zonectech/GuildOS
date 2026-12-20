'use client';
import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark' | 'system';
const KEY = 'otr-theme';

/** Runs in <head> before paint, so there is no flash of the wrong theme. Dark unless the visitor chose otherwise. */
export const themeScript = `(function(){try{var t=localStorage.getItem('${KEY}')||'dark';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;

export function useTheme() {
  const [theme, setTheme] = useState<Theme>('dark');
  useEffect(() => { try { setTheme((localStorage.getItem(KEY) as Theme) || 'dark'); } catch { /* storage blocked */ } }, []);
  const apply = (next: Theme) => {
    setTheme(next);
    try { localStorage.setItem(KEY, next); } catch { /* storage blocked */ }
    document.cookie = `${KEY}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
    const dark = next === 'dark' || (next === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('light', !dark);
  };
  return { theme, setTheme: apply };
}
