import { beforeEach, describe, expect, it, vi } from 'vitest';

const user = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const inst = vi.hoisted(() => ({ current: null as null | { emailDomains: string[] } }));

vi.mock('../../models/user.model', () => ({ UserModel: { findById: () => ({ select: () => ({ lean: async () => user.current }) }) } }));
vi.mock('../../models/community.model', () => ({ CommunityModel: {} }));
vi.mock('../institution.service', async () => {
  const real = await vi.importActual<typeof import('../institution.service')>('../institution.service');
  return { ...real, findInstitutionByName: async () => inst.current };
});

import { chapterLeadSchool, twinMessage } from './chapter-school';

describe('chapterLeadSchool', () => {
  beforeEach(() => { user.current = {}; inst.current = { emailDomains: ['futminna.edu.ng'] }; });

  it('counts a verified school email from the chapter school', async () => {
    user.current = { communityAccessEmail: 'ada@st.futminna.edu.ng', communityAccessEmailVerified: true };
    expect(await chapterLeadSchool('u', 'FUT Minna')).toEqual({ email: 'ada@st.futminna.edu.ng', ok: true });
  });

  it('counts the sign-up email when it is that school email', async () => {
    user.current = { email: 'ada@futminna.edu.ng', emailVerified: true };
    expect((await chapterLeadSchool('u', 'FUT Minna')).ok).toBe(true);
  });

  it('refuses a school email from another school', async () => {
    user.current = { communityAccessEmail: 'ada@abu.edu.ng', communityAccessEmailVerified: true };
    expect((await chapterLeadSchool('u', 'FUT Minna')).ok).toBe(false);
  });

  it('refuses when no school email is verified', async () => {
    user.current = { email: 'ada@gmail.com', emailVerified: true };
    expect(await chapterLeadSchool('u', 'FUT Minna')).toEqual({ email: '', ok: false });
  });

  it('accepts any verified school email where the school has no known domains', async () => {
    inst.current = null;
    user.current = { communityAccessEmail: 'ada@unilag.edu.ng', communityAccessEmailVerified: true };
    expect((await chapterLeadSchool('u', 'University of Lagos')).ok).toBe(true);
  });
});

describe('twinMessage', () => {
  it('names the existing chapter and the rule', () => {
    expect(twinMessage({ name: 'GDG FUT Minna' }, 'Google Developer Groups', 'FUT Minna')).toContain('Only one chapter per school');
  });
});
