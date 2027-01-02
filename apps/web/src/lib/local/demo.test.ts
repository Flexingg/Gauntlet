import { beforeEach, describe, expect, it } from 'vitest';
import type { ChallengeDetail, FriendsResponse, MeUser, TodayResponse } from '@gauntlet/shared';
import type { BlockedPerson } from '../safety';
import { demoDispatch, resetDemoState } from './demo';

describe('demo account', () => {
  beforeEach(() => {
    resetDemoState();
  });

  it('serves populated Today, Challenges, and Friends data', async () => {
    const me = (await demoDispatch('GET', '/api/me', undefined)) as MeUser;
    expect(me.demo).toBe(true);

    const today = (await demoDispatch('GET', '/api/me/today', undefined)) as TodayResponse;
    expect(today.hasSources).toBe(true);
    expect(today.featured?.name).toBe('Weekend 100K');

    const challenges = (await demoDispatch(
      'GET',
      '/api/challenges',
      undefined,
    )) as ChallengeDetail[];
    expect(challenges.map((c) => c.name)).toContain('Weekend 100K');
    expect(challenges.map((c) => c.name)).toContain('Daily 10K Solo');

    const friends = (await demoDispatch('GET', '/api/friends', undefined)) as FriendsResponse;
    expect(friends.friends.length).toBe(4);
    expect(friends.requests.length).toBe(1);
  });

  it('hides challenges and friends immediately when blocking a creator and restores on unblock', async () => {
    await demoDispatch('POST', '/api/blocks', { userId: 'demo-maya', name: 'Maya Rivera' });

    const blocks = (await demoDispatch('GET', '/api/blocks', undefined)) as BlockedPerson[];
    expect(blocks).toEqual([{ id: 'demo-maya', displayName: 'Maya Rivera' }]);

    const challenges = (await demoDispatch(
      'GET',
      '/api/challenges',
      undefined,
    )) as ChallengeDetail[];
    expect(challenges.map((c) => c.name)).not.toContain('Weekend 100K');

    const friends = (await demoDispatch('GET', '/api/friends', undefined)) as FriendsResponse;
    expect(friends.friends.map((f) => f.id)).not.toContain('demo-maya');

    await demoDispatch('DELETE', '/api/blocks/demo-maya', undefined);
    const afterUnblock = (await demoDispatch(
      'GET',
      '/api/challenges',
      undefined,
    )) as ChallengeDetail[];
    expect(afterUnblock.map((c) => c.name)).toContain('Weekend 100K');
  });

  it('resets state on DELETE /api/me', async () => {
    await demoDispatch('PATCH', '/api/me', { displayName: 'Changed Name' });
    await demoDispatch('DELETE', '/api/me', undefined);
    const me = (await demoDispatch('GET', '/api/me', undefined)) as MeUser;
    expect(me.displayName).toBe('Jordan Ellis');
  });
});
