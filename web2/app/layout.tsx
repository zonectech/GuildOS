import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { Archivo, Barlow_Semi_Condensed, Inter } from 'next/font/google';
import localFont from 'next/font/local';
import './globals.css';
import { Providers } from './providers';
import { ErrorAlerts } from '@/components/error-alerts';
import { Shell } from '@/components/shell/shell';
import { PreconnectApi } from '@/components/shell/preconnect';
import { Pwa } from '@/components/shell/pwa';
import { BRAND, NOINDEX } from '@/lib/brand';
import { themeScript } from '@/lib/theme';

// The type of hacktoberfest.com: condensed display, Inter for reading, Martian Mono for labels.
const display = Archivo({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--font-archivo', display: 'swap' });
// The narrow face of the small verified-community note (its look before the purple palette).
const note = Barlow_Semi_Condensed({ subsets: ['latin'], weight: ['600'], variable: '--font-barlow', display: 'swap', preload: false });
const body = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
// Martian Mono is served from the app (variable, latin), so a slow font CDN never stops a build.
const mono = localFont({ src: './fonts/martian-mono-latin.woff2', weight: '100 800', variable: '--font-martian', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://kintriva.vercel.app'),
  title: { default: `${BRAND}: every event you attend counts`, template: `%s · ${BRAND}` },
  description: 'Find campus events, register, get scanned in, and collect a stamp for every event you attend.',
  // Added to an iPhone's home screen, it opens full screen like an app.
  appleWebApp: { capable: true, title: BRAND, statusBarStyle: 'default' },
  // A test copy on the live API (NEXT_PUBLIC_NOINDEX=1) stays out of search results.
  ...(NOINDEX ? { robots: { index: false, follow: false, nocache: true } } : {}),
  // Google Search Console's HTML-tag check: paste only the code from its content="..." into this setting in Vercel.
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ? { verification: { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION } } : {}),
};
export const viewport: Viewport = {
  themeColor: '#250F52',
  width: 'device-width', initialScale: 1, viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${display.variable} ${note.variable} ${body.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <link rel="stylesheet" href="/theme.css" />
        <Script id="theme-init" strategy="afterInteractive">{themeScript}</Script>
      </head>
      <body className="min-h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:border-2 focus:border-night focus:bg-coral focus:px-4 focus:py-2.5 focus:font-mono focus:text-[14px] focus:font-semibold focus:text-night">Skip to content</a>
        <PreconnectApi />
        <ErrorAlerts />
        <Providers>
          <Shell>
            <main id="main" tabIndex={-1} className="min-h-dvh outline-none pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-0">{children}</main>
          </Shell>
          <Pwa />
        </Providers>
      </body>
    </html>
  );
}
