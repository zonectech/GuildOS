import { describe, expect, it, vi, beforeEach } from 'vitest';

const taken = new Set<string>();
vi.mock('../../models/community.model', () => ({
  CommunityModel: {
    exists: vi.fn(async (filter: { $or: Array<{ slug?: string; previousSlugs?: string }> }) => {
      const h = filter.$or[0].slug as string;
      return taken.has(h) ? { _id: 'x' } : null;
    }),
  },
}));
vi.mock('../../models/leadership-role.model', () => ({ LeadershipRoleModel: {} }));
vi.mock('../../models/membership-activity.model', () => ({ MembershipActivityModel: {} }));
vi.mock('../reputation.service', () => ({ awardReputation: vi.fn(), roleReputation: vi.fn() }));
vi.mock('../feed.service', () => ({ createMilestonePost: vi.fn() }));

import { handleProblem, normalizeHandle, suggestHandle } from './community-shared';

describe('community handles', () => {
  beforeEach(() => taken.clear());

  it('turns typed text into handle form', () => {
    expect(normalizeHandle('  Campus Design Circle!! ')).toBe('campus-design-circle');
    expect(normalizeHandle('A'.repeat(40))).toHaveLength(30);
  });

  it('explains handles that cannot be used', () => {
    expect(handleProblem('ab')).toMatch(/at least 3/);
    expect(handleProblem('request')).toMatch(/kept for Kintriva/);
    expect(handleProblem('-abc')).toMatch(/letters, numbers and hyphens/);
    expect(handleProblem('64b7f0c2a1b2c3d4e5f60718')).toMatch(/word/);
    expect(handleProblem('design-circle-futminna')).toBeNull();
  });

  it('suggests the name first, then numbered versions', async () => {
    expect(await suggestHandle('Campus Design Circle')).toBe('campus-design-circle');
    taken.add('campus-design-circle');
    expect(await suggestHandle('Campus Design Circle')).toBe('campus-design-circle-2');
    expect(await suggestHandle('!!')).toBe('community');
  });
});
