/**
 * Smaller routes: a challenge's "Show events" (your own workouts; friends' stay on their phones),
 * the featured challenge on Today, moving yourself between teams, your heatmap and head to head,
 * and placeholders for screens that come back in later phases (reviews, recaps, the XP race).
 */
import {
  addDays,
  HEATMAP_METRICS,
  heatmapQuerySchema,
  type ChallengeEvent,
  type ChallengeEventsResponse,
  type CompareResponse,
  type HeatmapResponse,
  type ReviewList,
} from '@gauntlet/shared';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { badRequest, forbidden } from '../apiError';
import { getChallenge, challengeStatus } from './challenges';
import { account, cloud, localStore, today } from './ctx';
import { getPref, setPref } from './prefs';
import { dispatch, route } from './router';
import { getUsers, publicUser } from './users';

const notYet = () => {
  throw badRequest('This comes in a later version of Gauntlet.');
};

route(
  'GET /api/challenges/:id/events',
  async ({ params, query }): Promise<ChallengeEventsResponse> => {
    const { uid } = cloud();
    const ch = await getChallenge(params.id!);
    if (!ch.members.includes(uid)) throw forbidden('Join the challenge to see its events');
    const date = query.get('date') ?? '';
    const a = account();
    const mine = (await localStore.listEvents({ from: date, to: date })).map(
      (e): ChallengeEvent => ({
        id: e.id,
        kind: 'workout',
        title: e.label,
        detail: [
          e.durationMin ? `${Math.round(e.durationMin)} min` : null,
          e.distanceMeters ? `${(e.distanceMeters / 1000).toFixed(1)} km` : null,
          e.calories ? `${Math.round(e.calories)} kcal` : null,
        ]
          .filter(Boolean)
          .join(' · '),
        source: e.source,
        workoutId: e.id,
      }),
    );
    const others = ch.members.filter((m) => m !== uid);
    const names = await getUsers(others);
    return {
      date,
      groups: [
        {
          user: publicUser(uid, a.displayName),
          isMe: true,
          status: 'ok',
          events: mine,
        },
        // Workouts never leave a phone, so friends' details aren't available here.
        ...others.map((id) => ({
          user: names.get(id) ?? publicUser(id, null),
          isMe: false,
          status: 'hidden' as const,
          events: [],
        })),
      ],
      more: 0,
    };
  },
);

route('PATCH /api/challenges/:id/featured', async ({ params, body }) => {
  const on = !!(body as { featured?: boolean })?.featured;
  const current = await getPref<string | null>('featuredChallenge', null);
  if (on) await setPref('featuredChallenge', params.id);
  else if (current === params.id) await setPref('featuredChallenge', null);
  return dispatch('GET', `/api/challenges/${params.id}`, undefined);
});

/** Each person picks their own team (a score document only its owner may write). */
route('PATCH /api/challenges/:id/teams/:team/members', async ({ params, body }) => {
  const { db, uid } = cloud();
  const ids = (body as { userIds?: string[] })?.userIds ?? [];
  if (ids.some((id) => id !== uid)) throw badRequest('Everyone picks their own team.');
  const ch = await getChallenge(params.id!);
  if (challengeStatus(ch) !== 'upcoming') throw badRequest('Teams are locked once it starts.');
  if (!ch.teams?.[params.team!]) throw badRequest('No such team');
  await setDoc(
    doc(db, 'challenges', ch.id, 'scores', uid),
    { teamId: params.team, updated: serverTimestamp() },
    { merge: true },
  );
  return dispatch('GET', `/api/challenges/${ch.id}`, undefined);
});

route('GET /api/workouts/:id', ({ params }) =>
  dispatch('GET', `/api/me/workouts/${encodeURIComponent(params.id!)}`, undefined),
);

route('GET /api/me/reviews', (): ReviewList => ({ months: [], years: [] }));
route('GET /api/me/review/:period', notYet);
route('GET /api/me/recap/:week', notYet);
/** Your own calendar heatmap from this phone's numbers. Others' stay on their phones. */
route('GET /api/users/:id/heatmap', async ({ params, query }): Promise<HeatmapResponse> => {
  const a = account();
  if (params.id !== a.uid && params.id !== 'me')
    throw forbidden('Their daily numbers stay on their phone.');
  const q = heatmapQuerySchema.parse({
    metric: query.get('metric') ?? undefined,
    year: query.get('year') ?? undefined,
  });
  const m = HEATMAP_METRICS.find((x) => x.key === q.metric)!;
  const end = q.year ? `${q.year}-12-31` : today();
  const start = q.year ? `${q.year}-01-01` : addDays(end, -364);
  const { priorities } = await import('./me');
  const rows = await localStore.mergedRows({
    from: start,
    to: end,
    priorities: await priorities(),
  });
  const days = rows
    .filter((r) => r.metric === m.key && r.value > 0)
    .map((r): [string, number] => [r.date, r.value])
    .sort((x, y) => x[0].localeCompare(y[0]));
  return { metric: m.key, label: m.label, unit: m.unit, decimals: m.decimals, start, end, days };
});

/** Head to head: your record in challenges you both finished. Their stats stay on their phone. */
route('GET /api/users/:id/compare', async ({ params, query }): Promise<CompareResponse> => {
  const them = params.id!;
  const range = (['day', 'week', 'month'] as const).find((r) => r === query.get('range')) ?? 'week';
  const { listMine } = await import('./challenges');
  const shared = (await listMine())
    .filter((c) => c.status === 'completed' && !c.solo)
    .map((c) => ({
      me: c.standings.find((s) => s.isMe)?.rank,
      them: c.standings.find((s) => s.user.id === them)?.rank,
    }))
    .filter((r): r is { me: number; them: number } => r.me != null && r.them != null);
  const name = (await getUsers([them])).get(them)?.displayName ?? '';
  return {
    range,
    metrics: [],
    record: {
      me: shared.filter((r) => r.me < r.them).length,
      them: shared.filter((r) => r.them < r.me).length,
      shared: shared.length,
    },
    theirsHidden: true,
    theirName: name,
  };
});
route('GET /api/badges/race', ({ query }) => ({
  range: query.get('range') || '30d',
  dates: [],
  series: [],
  truncated: false,
}));
route('POST /api/me/keep-account', () => ({ ok: true }));
