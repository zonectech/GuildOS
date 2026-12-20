import { cookies } from 'next/headers';

// Same values as globals.css (:root and .dark); this only pins the one the visitor chose.
const LIGHT = `
:root {
  --paper:#F4F2EC!important;--surface:#F8F7F0!important;--raised:#F8F7F0!important;--ink:#190A38!important;
  --muted:#5B4F78!important;--line:#190A38!important;--mist:#E9E4F2!important;--green:#3D1D7D!important;
  --green-text:#3D1D7D!important;--tint:#D9CFF2!important;--coral-text:#B3261E!important;
  --stamp-gold:#9A6A00!important;--glow:transparent!important;--shadow-lift:7px 7px 0 #190A38!important;
  color-scheme:light!important;
}`;
const DARK = `
:root {
  --paper:#3D1D7D!important;--surface:#4A2A8C!important;--raised:#5A3BA0!important;--ink:#F8F7F0!important;
  --muted:#D9CFF2!important;--line:#190A38!important;--mist:#4F3094!important;--green:#190A38!important;
  --green-text:#D4EC74!important;--tint:#4F3094!important;--coral-text:#F6C4C1!important;
  --stamp-gold:#F5A060!important;--glow:transparent!important;--shadow-lift:7px 7px 0 #190A38!important;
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
