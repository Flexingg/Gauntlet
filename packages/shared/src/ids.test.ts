import { describe, expect, it } from 'vitest';
import {
  createChallengeSchema,
  createInviteSchema,
  joinChallengeSchema,
  respondChallengeSchema,
} from './api.js';
import { idSchema } from './ids.js';
import { nudgeBodySchema } from './social.js';
import { moveTeamMembersSchema } from './teams.js';

// Real shapes: a Firebase Auth uid, a Firestore auto id, and a team key.
const UID = 'kZ3vQ9xYp2TfB7mR1sLw0aHcE4u2';
const CHALLENGE = 'Xb4kP9qLm2Rt7VwZ1sNy';

describe('ids', () => {
  it('accepts Firebase uids, Firestore ids and team keys', () => {
    for (const id of [UID, CHALLENGE, 't1', 'alice']) expect(idSchema.parse(id)).toBe(id);
  });

  it('rejects empty, too long and path-like ids', () => {
    for (const id of ['', 'a'.repeat(129), 'users/abc', 'a b', '../x'])
      expect(idSchema.safeParse(id).success).toBe(false);
  });

  it('a challenge can invite friends by their Firebase uid', () => {
    const b = createChallengeSchema.parse({
      name: 'Step Week',
      metric: 'steps',
      scoring: 'total',
      startDate: '2026-12-14',
      endDate: '2026-12-20',
      timezone: 'America/New_York',
      inviteUserIds: [UID],
    });
    expect(b.inviteUserIds).toEqual([UID]);
  });

  it('team keys and challenge ids pass where the app sends them', () => {
    expect(joinChallengeSchema.parse({ teamId: 't2' }).teamId).toBe('t2');
    expect(respondChallengeSchema.parse({ accept: true, teamId: 't1' }).teamId).toBe('t1');
    expect(nudgeBodySchema.parse({ userId: UID, challengeId: CHALLENGE }).challengeId).toBe(
      CHALLENGE,
    );
    expect(
      createInviteSchema.parse({ kind: 'challenge', challengeId: CHALLENGE }).challengeId,
    ).toBe(CHALLENGE);
    expect(moveTeamMembersSchema.parse({ userIds: [UID] }).userIds).toEqual([UID]);
  });
});
