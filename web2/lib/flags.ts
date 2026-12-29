/**
 * Features that are built but kept out of sight until they're switched on in the host's settings
 * (Vercel → Environment Variables), with no code change.
 */

/** Community ratings and reviews (stars, breakdown, written reviews). On when set to 1. */
export const SHOW_COMMUNITY_RATINGS = process.env.NEXT_PUBLIC_SHOW_COMMUNITY_RATINGS === '1';
