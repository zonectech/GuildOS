import { siDiscord, siFacebook, siInstagram, siTiktok, siX, siYoutube } from 'simple-icons';
import { Briefcase, Globe } from 'lucide-react';

export type SocialSite = 'instagram' | 'x' | 'tiktok' | 'linkedin' | 'youtube' | 'facebook' | 'website' | 'discord';

/** Labels for the links a community can add, in the order they're shown. */
export const SOCIAL_SITES: { site: Exclude<SocialSite, 'discord'>; label: string; hint: string }[] = [
  { site: 'instagram', label: 'Instagram', hint: '@handle or link' },
  { site: 'x', label: 'X', hint: '@handle or link' },
  { site: 'tiktok', label: 'TikTok', hint: '@handle or link' },
  { site: 'linkedin', label: 'LinkedIn', hint: 'Page link' },
  { site: 'youtube', label: 'YouTube', hint: '@handle or link' },
  { site: 'facebook', label: 'Facebook', hint: 'Page name or link' },
  { site: 'website', label: 'Website', hint: 'yoursite.com' },
];

// Black marks (X, TikTok) follow the text colour so they stay visible in dark mode.
const ICONS = {
  instagram: { path: siInstagram.path, color: `#${siInstagram.hex}`, title: 'Instagram' },
  x: { path: siX.path, color: 'currentColor', title: 'X' },
  tiktok: { path: siTiktok.path, color: 'currentColor', title: 'TikTok' },
  youtube: { path: siYoutube.path, color: `#${siYoutube.hex}`, title: 'YouTube' },
  facebook: { path: siFacebook.path, color: `#${siFacebook.hex}`, title: 'Facebook' },
  discord: { path: siDiscord.path, color: `#${siDiscord.hex}`, title: 'Discord' },
} as const;

/** Which site a link points to, from its address. */
export function siteOf(url: string): SocialSite {
  const host = (() => { try { return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^(www\.|m\.)/, '').toLowerCase(); } catch { return ''; } })();
  if (host === 'instagram.com') return 'instagram';
  if (host === 'x.com' || host === 'twitter.com') return 'x';
  if (host === 'tiktok.com') return 'tiktok';
  if (host === 'linkedin.com') return 'linkedin';
  if (host === 'youtube.com' || host === 'youtu.be') return 'youtube';
  if (host === 'facebook.com' || host === 'fb.com') return 'facebook';
  if (host === 'discord.gg' || host === 'discord.com') return 'discord';
  return 'website';
}

/** The site's own mark next to a link, so people see at a glance where it goes. */
export function SocialIcon({ site, size = 18 }: { site: SocialSite; size?: number }) {
  if (site === 'linkedin') return <Briefcase size={size} className="shrink-0 text-[#0A66C2]" aria-label="LinkedIn" />;
  if (site === 'website') return <Globe size={size} className="shrink-0 text-green-text" aria-label="Website" />;
  const icon = ICONS[site];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} role="img" aria-label={icon.title} className="shrink-0" fill={icon.color}>
      <path d={icon.path} />
    </svg>
  );
}
