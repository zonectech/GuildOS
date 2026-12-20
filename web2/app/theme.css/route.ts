import { cookies } from 'next/headers';

// Same values as globals.css (:root and .dark); this only pins the one the visitor chose.
const LIGHT = `
:root {
  --paper:#F2F2EB!important;--surface:#F7F7F2!important;--raised:#F7F7F2!important;--ink:#10201D!important;
  --muted:#52635F!important;--line:#10201D!important;--mist:#E4E5DA!important;--green:#3D5F58!important;
  --green-text:#3D5F58!important;--tint:#CFE0DB!important;--coral-text:#B3261E!important;
  --stamp-gold:#9A6A00!important;--glow:transparent!important;--shadow-lift:7px 7px 0 #10201D!important;
  color-scheme:light!important;
}`;
const DARK = `
:root {
  --paper:#3D5F58!important;--surface:#46695F!important;--raised:#52786F!important;--ink:#F7F7F2!important;
  --muted:#CFE0DB!important;--line:#10201D!important;--mist:#4A6E66!important;--green:#10201D!important;
  --green-text:#D4EC74!important;--tint:#4A6E66!important;--coral-text:#F6C4C1!important;
  --stamp-gold:#F4A261!important;--glow:transparent!important;--shadow-lift:7px 7px 0 #10201D!important;
  color-scheme:dark!important;
}`;

export async function GET() {
  const theme = (await cookies()).get('otr-theme')?.value;
  // Only pins an explicit choice. With none, the page starts dark from the class on <html>.
  const css = theme === 'dark' ? DARK : theme === 'light' ? LIGHT : '';
  return new Response(css, {
    headers: {
      'Content-Type': 'text/css; charset=utf-8',
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
    },
  });
}
