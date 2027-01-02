/**
 * Interactive offline demo account for App Store review and "Try the demo".
 * Loaded lazily from router.ts only when signed into demo mode, so regular users pay zero bundle
 * cost. Keeps all mutations (challenges, blocking, reporting, display name, rings) in memory and
 * resets cleanly on DELETE /api/me or sign-out.
 */
import {
  addDays,
  buildDay,
  buildOverview,
  buildRingsFromRows,
  buildToday,
  buildTrends,
  computeStandings,
  createChallengeSchema,
  daysBetween,
  displayDefaultsFor,
  EMPTY_HOME_CARDS,
  HEATMAP_METRICS,
  initials,
  levelFor,
  maxDate,
  metricDef,
  metricTitle,
  milestones,
  personalBests,
  progressSeries,
  rematchName,
  resolveDisplay,
  ringsOf,
  soloGraph,
  soloProgress,
  statMeta,
  todayIn,
  trendsNeedFrom,
  type AllTimeStats,
  type AppNotification,
  type BadgeCatalogResponse,
  type BadgeSummary,
  type BadgeTimelineResponse,
  type ChallengeDetail,
  type ChallengeProgress,
  type ChallengeResult,
  type ChallengeStatus,
  type ChallengeSummary,
  type CompareResponse,
  type DayResponse,
  type Friend,
  type FriendRequest,
  type FriendsResponse,
  type HeatmapResponse,
  type HomeCards,
  type Invite,
  type MetricAggregate,
  type MetricKey,
  type MetricRow,
  type MeUser,
  type NotificationPrefsResponse,
  type NotificationsPage,
  type NudgeStatus,
  type ProfileResponse,
  type PublicUser,
  type RingConfig,
  type ScoringMode,
  type ScoringRules,
  type SoloConfig,
  type StandingRow,
  type StatSourceResponse,
  type SyncResponse,
  type TodayResponse,
  type TrendRange,
  type TrendsOverview,
  type TrendsResponse,
  type UserSettings,
  type WorkoutsResponse,
} from '@gauntlet/shared';
import { badRequest, notFound } from '../apiError';
import { COR925_URLS } from '../cor925/config';
import { deviceLocale, timezone } from '../platform';
import { REPORT_REASONS, type BlockedPerson } from '../safety';
import type { Account } from './ctx';

export const DEMO_EMAIL = 'demo@gauntlet.cor925.com';
export const DEMO_PASSWORD = 'gauntlet-demo';

export const DEMO_ACCOUNT: Account = {
  uid: 'demo-me',
  email: DEMO_EMAIL,
  displayName: 'Jordan Ellis',
  photoURL: '',
  cloud: false,
  demo: true,
};

interface DemoChallenge {
  id: string;
  name: string;
  createdBy: string;
  metric: MetricKey;
  aggregate: MetricAggregate;
  lowerIsBetter: boolean;
  scoring: ScoringMode;
  goal: number | null;
  startDate: string;
  endDate: string;
  members: string[];
  invited: string[];
  solo: SoloConfig | null;
  stake: string | null;
  /** Daily scores per uid: { [uid]: { [date]: value } } */
  daily: Record<string, Record<string, number>>;
}

interface DemoState {
  displayName: string;
  settings: UserSettings;
  rings: RingConfig;
  homeCards: HomeCards;
  rows: MetricRow[];
  friends: string[];
  incomingRequests: string[];
  blocked: Map<string, string>;
  challenges: DemoChallenge[];
  notifications: AppNotification[];
  reports: { userId: string; challengeId?: string; reason: string; details: string }[];
  featuredId: string | null;
  lastSyncedAt: string;
}

const PEOPLE: Record<string, PublicUser> = {
  'demo-me': { id: 'demo-me', displayName: 'Jordan Ellis', initials: 'JE', level: 4 },
  'demo-maya': { id: 'demo-maya', displayName: 'Maya Rivera', initials: 'MR', level: 5 },
  'demo-dre': { id: 'demo-dre', displayName: 'Dre Thomas', initials: 'DT', level: 3 },
  'demo-sam': { id: 'demo-sam', displayName: 'Sam Kowalski', initials: 'SK', level: 4 },
  'demo-priya': { id: 'demo-priya', displayName: 'Priya Patel', initials: 'PP', level: 2 },
  'demo-alex': { id: 'demo-alex', displayName: 'Alex Chen', initials: 'AC', level: 3 },
};

const DEFAULT_DEMO_SETTINGS: UserSettings = {
  shareWorkoutDetails: true,
  shareEvents: true,
  healthConnectSync: true,
  shareProfileStats: true,
  units: 'imperial',
  clock: '12h',
  locale: deviceLocale,
  theme: null,
};

function seedRows(today: string): MetricRow[] {
  const rows: MetricRow[] = [];
  for (let i = 69; i >= 0; i--) {
    const date = addDays(today, -i);
    const wave = Math.sin(i * 0.7) * 0.18 + Math.cos(i * 0.31) * 0.12;
    const steps = Math.round(9800 * (1 + wave) + (i % 5 === 0 ? 1850 : 0));
    const distance = Number(((steps / 1310) * 1.0).toFixed(2));
    const activeMin = Math.max(18, Math.round(36 * (1 + wave)));
    const activeKcal = Math.round(490 * (1 + wave));
    const sleep = Number((7.2 + Math.sin(i * 0.5) * 0.7).toFixed(2));
    const floors = Math.max(4, Math.round(13 * (1 + wave)));
    const rhr = Math.round(57 - Math.sin(i * 0.4) * 2);
    const water = Math.round(2300 + Math.cos(i * 0.6) * 400);
    rows.push(
      { date, metric: 'steps', value: steps },
      { date, metric: 'distance', value: distance },
      { date, metric: 'active_minutes', value: activeMin },
      { date, metric: 'active_calories', value: activeKcal },
      { date, metric: 'sleep', value: sleep },
      { date, metric: 'floors', value: floors },
      { date, metric: 'resting_hr', value: rhr },
      { date, metric: 'water', value: water },
    );
  }
  return rows;
}

function makeDailyMap(
  start: string,
  end: string,
  today: string,
  base: number,
  seed: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  const last = end < today ? end : today;
  for (let d = start; d <= last; d = addDays(d, 1)) {
    const jitter = 0.84 + ((seed * 11 + d.charCodeAt(d.length - 1) * 7) % 9) * 0.04;
    out[d] = Math.round(base * jitter);
  }
  return out;
}

function createInitialState(): DemoState {
  const today = todayIn(timezone);
  const rows = seedRows(today);
  const myStepsByDate = Object.fromEntries(
    rows.filter((r) => r.metric === 'steps').map((r) => [r.date, r.value]),
  );

  const wStart = addDays(today, -3);
  const wEnd = addDays(today, 3);
  const sStart = addDays(today, -5);
  const sEnd = addDays(today, 8);
  const fStart = addDays(today, -14);
  const fEnd = addDays(today, -8);

  const myWeekend: Record<string, number> = {};
  for (let d = wStart; d <= today; d = addDays(d, 1)) myWeekend[d] = myStepsByDate[d] ?? 10200;

  const myStreak: Record<string, number> = {};
  for (let d = sStart; d <= today; d = addDays(d, 1))
    myStreak[d] = Math.max(10100, myStepsByDate[d] ?? 10400);

  const challenges: DemoChallenge[] = [
    {
      id: 'demo-weekend-100k',
      name: 'Weekend 100K',
      createdBy: 'demo-maya',
      metric: 'steps',
      aggregate: 'sum',
      lowerIsBetter: false,
      scoring: 'total',
      goal: 100000,
      startDate: wStart,
      endDate: wEnd,
      members: ['demo-maya', 'demo-me', 'demo-dre', 'demo-sam'],
      invited: [],
      solo: null,
      stake: 'Loser buys coffee',
      daily: {
        'demo-maya': makeDailyMap(wStart, wEnd, today, 11850, 1),
        'demo-me': myWeekend,
        'demo-dre': makeDailyMap(wStart, wEnd, today, 9240, 3),
        'demo-sam': makeDailyMap(wStart, wEnd, today, 8450, 4),
      },
    },
    {
      id: 'demo-streak',
      name: '10K Step Streak',
      createdBy: 'demo-me',
      metric: 'steps',
      aggregate: 'sum',
      lowerIsBetter: false,
      scoring: 'streak',
      goal: 10000,
      startDate: sStart,
      endDate: sEnd,
      members: ['demo-me', 'demo-dre', 'demo-priya'],
      invited: [],
      solo: null,
      stake: null,
      daily: {
        'demo-me': myStreak,
        'demo-dre': makeDailyMap(sStart, sEnd, today, 10200, 5),
        'demo-priya': makeDailyMap(sStart, sEnd, today, 9600, 6),
      },
    },
    {
      id: 'demo-solo',
      name: 'Daily 10K Solo',
      createdBy: 'demo-me',
      metric: 'steps',
      aggregate: 'sum',
      lowerIsBetter: false,
      scoring: 'total',
      goal: 70000,
      startDate: wStart,
      endDate: wEnd,
      members: ['demo-me'],
      invited: [],
      solo: { kind: 'target' },
      stake: null,
      daily: { 'demo-me': myWeekend },
    },
    {
      id: 'demo-sleep-invite',
      name: 'Sleep Reset',
      createdBy: 'demo-priya',
      metric: 'sleep',
      aggregate: 'avg',
      lowerIsBetter: false,
      scoring: 'daily_avg',
      goal: null,
      startDate: addDays(today, 1),
      endDate: addDays(today, 7),
      members: ['demo-priya', 'demo-sam'],
      invited: ['demo-me'],
      solo: null,
      stake: null,
      daily: {},
    },
    {
      id: 'demo-finished',
      name: 'Step Wars',
      createdBy: 'demo-dre',
      metric: 'steps',
      aggregate: 'sum',
      lowerIsBetter: false,
      scoring: 'total',
      goal: null,
      startDate: fStart,
      endDate: fEnd,
      members: ['demo-me', 'demo-maya', 'demo-dre', 'demo-sam'],
      invited: [],
      solo: null,
      stake: null,
      daily: {
        'demo-me': makeDailyMap(fStart, fEnd, fEnd, 11900, 2),
        'demo-maya': makeDailyMap(fStart, fEnd, fEnd, 11100, 7),
        'demo-dre': makeDailyMap(fStart, fEnd, fEnd, 9600, 8),
        'demo-sam': makeDailyMap(fStart, fEnd, fEnd, 8900, 9),
      },
    },
  ];

  const nowIso = new Date(Date.now() - 15 * 60_000).toISOString();
  const notifications: AppNotification[] = [
    {
      id: 'demo-n1',
      kind: 'challenge_invite',
      title: 'Priya invited you to Sleep Reset',
      body: '7-day average sleep challenge starts tomorrow.',
      url: '/c/demo-sleep-invite',
      read: false,
      createdAt: nowIso,
    },
    {
      id: 'demo-n2',
      kind: 'lead_change',
      title: 'Maya took 1st in Weekend 100K',
      body: 'You are right behind—one walk flips the lead.',
      url: '/c/demo-weekend-100k',
      read: false,
      createdAt: new Date(Date.now() - 90 * 60_000).toISOString(),
    },
  ];

  return {
    displayName: 'Jordan Ellis',
    settings: { ...DEFAULT_DEMO_SETTINGS },
    rings: ringsOf(null),
    homeCards: { ...EMPTY_HOME_CARDS },
    rows,
    friends: ['demo-maya', 'demo-dre', 'demo-sam', 'demo-priya'],
    incomingRequests: ['demo-alex'],
    blocked: new Map(),
    challenges,
    notifications,
    reports: [],
    featuredId: 'demo-weekend-100k',
    lastSyncedAt: new Date(Date.now() - 120_000).toISOString(),
  };
}

let state: DemoState | null = null;
function getState(): DemoState {
  state ??= createInitialState();
  return state;
}

export function resetDemoState(): void {
  state = null;
}

function userFor(uid: string): PublicUser {
  const s = getState();
  if (uid === 'demo-me') {
    return {
      id: 'demo-me',
      displayName: s.displayName,
      initials: initials(s.displayName),
      level: 4,
    };
  }
  return PEOPLE[uid] ?? { id: uid, displayName: 'Friend', initials: 'FR', level: 1 };
}

function challengeStatus(c: DemoChallenge, today: string): ChallengeStatus {
  if (today < c.startDate) return 'upcoming';
  if (today > c.endDate) return 'completed';
  return 'active';
}

function rulesOf(c: DemoChallenge, today: string): ScoringRules {
  return {
    scoring: c.scoring,
    aggregate: c.aggregate,
    lowerIsBetter: c.lowerIsBetter,
    goal: c.goal,
    startDate: c.startDate,
    endDate: c.endDate,
    asOf: today,
  };
}

function detailOf(c: DemoChallenge): ChallengeDetail {
  const s = getState();
  const today = todayIn(timezone);
  const members = c.members.filter((id) => !s.blocked.has(id));
  const invitedIds = c.invited.filter((id) => !s.blocked.has(id));
  const rules = rulesOf(c, today);
  const series = members.map((uid) => ({
    userId: uid,
    days: Object.entries(c.daily[uid] ?? {}).map(([date, value]) => ({ date, value })),
  }));
  const computed = computeStandings(rules, series);
  const status = challengeStatus(c, today);
  const def = metricDef(c.metric);
  const standings: StandingRow[] = computed.map((r) => ({
    user: userFor(r.userId),
    rank: r.rank,
    score: r.score,
    progress: r.progress,
    reachedGoalOn: r.reachedGoalOn,
    todayValue: r.todayValue,
    state: 'joined',
    lastSyncedAt: s.lastSyncedAt,
    isMe: r.userId === 'demo-me',
    teamId: null,
  }));

  const mine = computed.find((r) => r.userId === 'demo-me');
  const solo = c.solo
    ? soloProgress({
        solo: c.solo,
        rules,
        today,
        days: Object.entries(c.daily['demo-me'] ?? {}).map(([date, value]) => ({ date, value })),
      })
    : null;

  let gap: ChallengeSummary['gap'] = null;
  if (mine && mine.score != null) {
    const idx = computed.indexOf(mine);
    const ahead = computed
      .slice(0, idx)
      .reverse()
      .find((x) => x.score != null && x.rank < mine.rank);
    const behind = computed[idx + 1];
    const other = ahead ?? (behind && behind.score != null ? behind : undefined);
    if (other && other.score != null) {
      gap = {
        user: userFor(other.userId),
        amount: Math.abs(other.score - mine.score),
        ahead: !!ahead,
      };
    }
  }
  const leader = computed[0];
  const myState = members.includes('demo-me')
    ? 'joined'
    : invitedIds.includes('demo-me')
      ? 'invited'
      : null;

  return {
    id: c.id,
    name: c.name,
    metric: c.metric,
    metricLabel: solo
      ? `${def.label} ${{ target: 'total', average: 'per day', streak: 'streak', improve: 'vs before' }[solo.kind]}`
      : metricTitle(def, c.scoring),
    unit: def.unit === 'h' ? 'hm' : def.unit,
    decimals: def.decimals,
    scoring: c.scoring,
    goal: c.goal,
    startDate: c.startDate,
    endDate: c.endDate,
    timezone,
    status,
    participantCount: members.length,
    myState,
    myRank: mine?.rank ?? null,
    myScore: mine?.score ?? null,
    leader:
      leader && leader.score != null ? { user: userFor(leader.userId), score: leader.score } : null,
    gap,
    daysLeft:
      status === 'completed'
        ? 0
        : Math.max(daysBetween(maxDate(today, c.startDate), c.endDate) + 1, 0),
    createdBy: c.createdBy,
    visibility: 'private',
    featured: s.featuredId === c.id,
    showEvents: false,
    solo,
    recurrence: null,
    seriesRound: null,
    teamScoring: null,
    stake: c.stake,
    soloConfig: c.solo,
    myParams: null,
    lowerIsBetter: c.lowerIsBetter,
    aggregate: c.aggregate,
    standings,
    invited: invitedIds.map(userFor),
    rematchOf: null,
    teams: null,
    myTeamId: null,
    series: null,
    stakeInfo: null,
    rematchSeries: null,
  };
}

function visibleChallenges(): ChallengeDetail[] {
  const s = getState();
  const order: Record<ChallengeStatus, number> = { active: 0, upcoming: 1, completed: 2 };
  return s.challenges
    .filter((c) => !s.blocked.has(c.createdBy))
    .filter((c) => c.members.includes('demo-me') || c.invited.includes('demo-me'))
    .map(detailOf)
    .sort((a, b) => order[a.status] - order[b.status] || a.endDate.localeCompare(b.endDate));
}

function meUser(): MeUser {
  const s = getState();
  return {
    id: 'demo-me',
    email: DEMO_EMAIL,
    displayName: s.displayName,
    initials: initials(s.displayName),
    timezone,
    visibility: 'private',
    handle: 'jordan',
    isAdmin: false,
    demo: true,
    level: 4,
    sparkyKeyStatus: 'revoked',
    deletionScheduledAt: null,
    settings: s.settings,
  };
}

function allTimeStats(): AllTimeStats {
  const s = getState();
  const steps = s.rows.filter((r) => r.metric === 'steps');
  const dist = s.rows.filter((r) => r.metric === 'distance');
  const mins = s.rows.filter((r) => r.metric === 'active_minutes');
  const cals = s.rows.filter((r) => r.metric === 'active_calories');
  return {
    since: steps[0]?.date ?? null,
    daysTracked: steps.length,
    totals: {
      steps: Math.round(steps.reduce((a, b) => a + b.value, 0)),
      distanceKm: Number(dist.reduce((a, b) => a + b.value, 0).toFixed(1)),
      activeMinutes: Math.round(mins.reduce((a, b) => a + b.value, 0)),
      activeCalories: Math.round(cals.reduce((a, b) => a + b.value, 0)),
      workouts: 28,
      liftVolumeKg: 0,
      liftSets: 0,
      fastHours: 0,
    },
    bests: {
      steps: Math.max(...steps.map((r) => r.value)),
      distanceKm: Math.max(...dist.map((r) => r.value)),
      liftVolumeKg: null,
      longestFastHours: null,
      stepStreakDays: 12,
    },
  };
}

export async function demoDispatch(method: string, path: string, body: unknown): Promise<unknown> {
  const s = getState();
  const url = new URL(path, 'http://gauntlet.local');
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const q = url.searchParams;
  const today = todayIn(timezone);

  // --- Account & Today ---
  if (method === 'GET' && p === '/api/me') return meUser();
  if (method === 'PATCH' && p === '/api/me') {
    const b = (body ?? {}) as { displayName?: string; settings?: Partial<UserSettings> };
    if (b.displayName?.trim()) s.displayName = b.displayName.trim().slice(0, 40);
    if (b.settings) s.settings = { ...s.settings, ...b.settings };
    return meUser();
  }
  if (method === 'DELETE' && p === '/api/me') {
    resetDemoState();
    return { ok: true };
  }
  if (method === 'POST' && p === '/api/me/sync') {
    s.lastSyncedAt = new Date().toISOString();
    return {
      ok: true,
      changed: 8,
      pulling: [],
    } satisfies SyncResponse;
  }
  if (method === 'GET' && p === '/api/me/today') {
    const list = visibleChallenges();
    const featured =
      list.find((c) => c.id === s.featuredId && c.status !== 'completed') ??
      list.find((c) => c.myState === 'joined' && c.status === 'active' && !c.solo) ??
      null;
    const recentRows = s.rows.filter((r) => r.date >= addDays(today, -1));
    const res: TodayResponse = {
      ...buildToday(recentRows, today),
      rings: buildRingsFromRows(s.rings, recentRows, today),
      lastSyncedAt: s.lastSyncedAt,
      featured,
      hasSources: true,
    };
    return res;
  }
  if (method === 'GET' && p === '/api/me/rings') return { rings: s.rings };
  if (method === 'PUT' && p === '/api/me/rings') {
    const b = (body ?? {}) as { rings?: RingConfig };
    if (b.rings) s.rings = b.rings;
    return { rings: s.rings };
  }
  if (method === 'GET' && p === '/api/me/day') {
    const date = q.get('date') || today;
    return buildDay({
      rows: s.rows,
      date,
      today,
      config: s.rings,
    }) satisfies DayResponse;
  }
  if (method === 'GET' && p === '/api/me/day/stat') {
    const date = q.get('date') || today;
    const metric = q.get('metric') || 'steps';
    const meta = statMeta(metric);
    if (!meta) throw badRequest('That stat is not valid');
    const hit = s.rows.find((r) => r.date === date && r.metric === metric);
    return {
      date,
      metric,
      ...meta,
      value: hit?.value ?? null,
      source: hit ? { key: 'health', label: 'Apple Health' } : null,
      rule: null,
      candidates: [],
      phone: null,
      overlap: false,
      updatedAt: s.lastSyncedAt,
    } satisfies StatSourceResponse;
  }
  if (method === 'GET' && p === '/api/me/trends') {
    const range = (q.get('range') || 'week') as TrendRange;
    const metric = q.get('metric') || 'steps';
    const from = trendsNeedFrom(range, today);
    const metricRows = s.rows.filter((r) => r.metric === metric && r.date >= from);
    const wins = visibleChallenges().filter(
      (c) => c.status === 'completed' && !c.solo && c.myRank === 1,
    ).length;
    return {
      ...buildTrends({
        metric,
        range,
        today,
        rows: metricRows,
      }),
      personalBests: personalBests(
        s.rows.filter((r) => r.metric === 'steps' || r.metric === 'distance'),
        {
          today,
          challengesWon: wins,
          display: resolveDisplay(s.settings, displayDefaultsFor(deviceLocale)),
        },
      ),
      rankHistory: null,
    } satisfies TrendsResponse;
  }
  if (method === 'GET' && p === '/api/me/trends/overview') {
    const range = (q.get('range') || 'week') as TrendRange;
    const from = trendsNeedFrom('month', today);
    return buildOverview({
      range,
      today,
      rows: s.rows.filter((r) => r.date >= from),
    }) satisfies TrendsOverview;
  }
  if (method === 'GET' && p === '/api/me/home-cards') return s.homeCards;
  if (method === 'POST' && p === '/api/me/home-cards') return s.homeCards;
  if (method === 'GET' && p === '/api/me/source-priority') return { priorities: {} };
  if (method === 'GET' && p === '/api/me/reviews') return { months: [], years: [] };
  if (method === 'GET' && p === '/api/me/workouts') {
    return { workouts: [] } satisfies WorkoutsResponse;
  }

  // --- Challenges ---
  if (method === 'GET' && p === '/api/challenges') {
    const status = q.get('status');
    const all = visibleChallenges();
    return status ? all.filter((c) => c.status === status) : all;
  }
  if (method === 'GET' && p === '/api/challenges/discover') return { challenges: [], canJoin: false };
  if (method === 'POST' && p === '/api/challenges') {
    const parsed = createChallengeSchema.parse(body);
    const def = metricDef(parsed.metric);
    const id = `demo-c-${Date.now()}`;
    const members = ['demo-me'];
    const invited = (parsed.inviteUserIds ?? []).filter((id) => !s.blocked.has(id));
    const newCh: DemoChallenge = {
      id,
      name: parsed.name,
      createdBy: 'demo-me',
      metric: parsed.metric,
      aggregate: def.aggregate,
      lowerIsBetter: !!def.lowerIsBetter,
      scoring: parsed.scoring,
      goal: parsed.goal ?? null,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      members,
      invited,
      solo: parsed.solo ?? null,
      stake: parsed.stake ?? null,
      daily: { 'demo-me': { [today]: 9840 } },
    };
    s.challenges.unshift(newCh);
    return detailOf(newCh);
  }
  let m: RegExpExecArray | null;
  if (method === 'GET' && (m = /^\/api\/challenges\/([^/]+)$/.exec(p))) {
    const ch = s.challenges.find((c) => c.id === m![1] && !s.blocked.has(c.createdBy));
    if (!ch) throw notFound('Challenge not found');
    return detailOf(ch);
  }
  if (method === 'GET' && (m = /^\/api\/challenges\/([^/]+)\/progress$/.exec(p))) {
    const ch = s.challenges.find((c) => c.id === m![1] && !s.blocked.has(c.createdBy));
    if (!ch) throw notFound('Challenge not found');
    const members = ch.members.filter((id) => !s.blocked.has(id));
    const rules = rulesOf(ch, today);
    const everyone = members.map((uid) => ({
      userId: uid,
      days: Object.entries(ch.daily[uid] ?? {}).map(([date, value]) => ({ date, value })),
    }));
    const ranked = computeStandings(rules, everyone);
    const { dates, series } = progressSeries(rules, everyone);
    const target = ch.solo ? soloGraph(ch.solo, ch.goal, null).target : null;
    return {
      dates,
      series: ranked.map((r) => ({
        user: userFor(r.userId),
        rank: r.rank,
        isMe: r.userId === 'demo-me',
        values: series.find((x) => x.userId === r.userId)?.values ?? [],
      })),
      target,
      valueKind: 'metric',
      lowerIsBetter: ch.lowerIsBetter,
      truncated: false,
      total: everyone.length,
    } satisfies ChallengeProgress;
  }
  if (method === 'GET' && (m = /^\/api\/challenges\/([^/]+)\/result$/.exec(p))) {
    const ch = s.challenges.find((c) => c.id === m![1] && !s.blocked.has(c.createdBy));
    if (!ch) throw notFound('Challenge not found');
    const detail = detailOf(ch);
    const myVals = Object.values(ch.daily['demo-me'] ?? {});
    return {
      challenge: detail,
      me: {
        rank: detail.myRank,
        score: detail.myScore,
        bestDay: myVals.length ? Math.max(...myVals) : null,
        daysWithData: myVals.length,
      },
      winner: detail.standings[0]?.user ?? null,
    } satisfies ChallengeResult;
  }
  if (method === 'POST' && (m = /^\/api\/challenges\/([^/]+)\/respond$/.exec(p))) {
    const ch = s.challenges.find((c) => c.id === m![1]);
    if (!ch) throw notFound('Challenge not found');
    const accept = !!(body as { accept?: boolean })?.accept;
    ch.invited = ch.invited.filter((id) => id !== 'demo-me');
    if (accept && !ch.members.includes('demo-me')) ch.members.push('demo-me');
    return detailOf(ch);
  }
  if (method === 'POST' && (m = /^\/api\/challenges\/([^/]+)\/leave$/.exec(p))) {
    const ch = s.challenges.find((c) => c.id === m![1]);
    if (ch) ch.members = ch.members.filter((id) => id !== 'demo-me');
    return { ok: true };
  }
  if (method === 'DELETE' && (m = /^\/api\/challenges\/([^/]+)$/.exec(p))) {
    s.challenges = s.challenges.filter((c) => c.id !== m![1]);
    return { ok: true };
  }
  if (method === 'POST' && (m = /^\/api\/challenges\/([^/]+)\/rematch$/.exec(p))) {
    const ch = s.challenges.find((c) => c.id === m![1]);
    if (!ch) throw notFound('Challenge not found');
    const span = Math.max(daysBetween(ch.startDate, ch.endDate), 6);
    const next: DemoChallenge = {
      ...ch,
      id: `demo-rematch-${Date.now()}`,
      name: rematchName(ch.name),
      createdBy: 'demo-me',
      startDate: today,
      endDate: addDays(today, span),
      daily: { 'demo-me': { [today]: 9840 } },
    };
    s.challenges.unshift(next);
    return detailOf(next);
  }
  if (method === 'PATCH' && (m = /^\/api\/challenges\/([^/]+)$/.exec(p))) {
    const ch = s.challenges.find((c) => c.id === m![1]);
    if (!ch) throw notFound('Challenge not found');
    const b = (body ?? {}) as { name?: string; stake?: string | null };
    if (b.name?.trim()) ch.name = b.name.trim();
    if (b.stake !== undefined) ch.stake = b.stake;
    return detailOf(ch);
  }
  if (method === 'PATCH' && (m = /^\/api\/challenges\/([^/]+)\/featured$/.exec(p))) {
    const featured = !!(body as { featured?: boolean })?.featured;
    s.featuredId = featured ? m![1]! : null;
    return { ok: true };
  }

  // --- Friends & Invites ---
  if (method === 'GET' && p === '/api/friends') {
    const friends: Friend[] = s.friends
      .filter((id) => !s.blocked.has(id))
      .map((id, idx) => ({
        ...userFor(id),
        lastSyncedAt: s.lastSyncedAt,
        status: idx === 0 ? 'Leading · Weekend 100K' : 'Synced recently',
        sharedRank: idx < 3 ? idx + 1 : null,
        online: idx < 2,
      }));
    const requests: FriendRequest[] = s.incomingRequests
      .filter((id) => !s.blocked.has(id))
      .map((id) => ({
        id: `req-${id}`,
        user: userFor(id),
        direction: 'incoming',
        createdAt: s.lastSyncedAt,
      }));
    return { friends, requests } satisfies FriendsResponse;
  }
  if (method === 'POST' && (m = /^\/api\/friends\/requests\/([^/]+)\/accept$/.exec(p))) {
    const uid = m![1]!;
    s.incomingRequests = s.incomingRequests.filter((id) => id !== uid);
    if (!s.friends.includes(uid)) s.friends.push(uid);
    return { ok: true };
  }
  if (method === 'DELETE' && (m = /^\/api\/friends\/([^/]+)$/.exec(p))) {
    const uid = m![1]!;
    s.friends = s.friends.filter((id) => id !== uid);
    s.incomingRequests = s.incomingRequests.filter((id) => id !== uid);
    return { ok: true };
  }
  if (method === 'POST' && p === '/api/invites') {
    const kind = ((body as { kind?: 'friend' | 'challenge' })?.kind ?? 'friend') as
      | 'friend'
      | 'challenge';
    return {
      code: 'DEMO2027',
      kind,
      url: COR925_URLS.invite('DEMO2027'),
      expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
    } satisfies Invite;
  }

  // --- Blocking & Reporting ---
  if (method === 'GET' && p === '/api/blocks') {
    return [...s.blocked.entries()].map(([id, displayName]) => ({
      id,
      displayName,
    })) satisfies BlockedPerson[];
  }
  if (method === 'POST' && p === '/api/blocks') {
    const b = (body ?? {}) as { userId?: string; name?: string };
    if (!b.userId || b.userId === 'demo-me') throw badRequest('Pick someone to block.');
    const label = b.name?.trim() || userFor(b.userId).displayName;
    s.blocked.set(b.userId, label);
    s.friends = s.friends.filter((id) => id !== b.userId);
    s.incomingRequests = s.incomingRequests.filter((id) => id !== b.userId);
    return { ok: true };
  }
  if (method === 'DELETE' && (m = /^\/api\/blocks\/([^/]+)$/.exec(p))) {
    s.blocked.delete(m![1]!);
    return { ok: true };
  }
  if (method === 'POST' && p === '/api/reports') {
    const b = (body ?? {}) as {
      userId?: string;
      challengeId?: string;
      reason?: string;
      details?: string;
    };
    if (!b.userId || b.userId === 'demo-me') throw badRequest('Pick someone to report.');
    if (!REPORT_REASONS.some((r) => r.key === b.reason)) throw badRequest('Pick a reason.');
    s.reports.push({
      userId: b.userId,
      challengeId: b.challengeId,
      reason: b.reason!,
      details: b.details ?? '',
    });
    return { ok: true };
  }

  // --- Profiles, Nudges, Badges, Notifications ---
  if (method === 'GET' && (m = /^\/api\/users\/([^/]+)\/profile$/.exec(p))) {
    const uid = m![1]!;
    if (s.blocked.has(uid)) throw notFound('Profile not available');
    const u = userFor(uid);
    const stats = allTimeStats();
    const isMe = uid === 'demo-me';
    return {
      user: {
        ...u,
        handle: u.displayName.split(' ')[0]!.toLowerCase(),
        friendship: isMe ? 'me' : s.friends.includes(uid) ? 'friends' : 'none',
        challenges: { played: 5, won: isMe ? 2 : 1 },
        visibility: 'public',
        memberSince: addDays(today, -120),
      },
      trophies: {
        gold: isMe ? 2 : 1,
        silver: 1,
        bronze: 1,
        list: [
          {
            challengeId: 'demo-finished',
            name: 'Step Wars',
            rank: isMe ? 1 : 2,
            field: 4,
            endDate: addDays(today, -8),
            metricLabel: 'Steps',
          },
        ],
      },
      stats,
      milestones: milestones(stats, isMe ? 2 : 1),
      shared: true,
    } satisfies ProfileResponse;
  }
  if (method === 'GET' && (m = /^\/api\/users\/([^/]+)\/heatmap$/.exec(p))) {
    const hm = HEATMAP_METRICS[0]!;
    const end = today;
    const start = addDays(end, -364);
    const days: [string, number][] = s.rows
      .filter((r) => r.metric === hm.key && r.value > 0)
      .map((r): [string, number] => [r.date, r.value])
      .sort((a, b) => a[0].localeCompare(b[0]));
    return {
      metric: hm.key,
      label: hm.label,
      unit: hm.unit,
      decimals: hm.decimals,
      start,
      end,
      days,
    } satisfies HeatmapResponse;
  }
  if (method === 'GET' && (m = /^\/api\/users\/([^/]+)\/compare$/.exec(p))) {
    const range = (['day', 'week', 'month'] as const).find((r) => r === q.get('range')) ?? 'week';
    return {
      range,
      theirName: userFor(m![1]!).displayName,
      theirsHidden: false,
      record: { me: 2, them: 1, shared: 3 },
      metrics: [
        { key: 'steps', label: 'Steps', unit: '', me: 71400, them: 68900 },
        { key: 'distance', label: 'Distance', unit: 'km', me: 54.2, them: 51.8 },
      ],
    } satisfies CompareResponse;
  }
  if (method === 'GET' && /^\/api\/nudges\/status\/[^/]+$/.test(p)) {
    return { canNudge: true, retryAt: null } satisfies NudgeStatus;
  }
  if (method === 'POST' && p === '/api/nudges') return { ok: true };
  if (method === 'GET' && p === '/api/badges/summary') {
    return {
      level: levelFor(650),
      earnedCount: 0,
      unseenCount: 0,
      latest: null,
    } satisfies BadgeSummary;
  }
  if (method === 'GET' && (m = /^\/api\/users\/([^/]+)\/badges$/.exec(p))) {
    const uid = m![1] === 'me' ? 'demo-me' : m![1]!;
    if (s.blocked.has(uid)) throw notFound('Badges not available');
    return {
      user: userFor(uid),
      level: levelFor(uid === 'demo-me' ? 650 : 320),
      showcase: [],
      badges: [],
      earnedCount: 0,
    } satisfies BadgeCatalogResponse;
  }
  if (method === 'GET' && (m = /^\/api\/users\/([^/]+)\/badges\/timeline$/.exec(p))) {
    const uid = m![1] === 'me' ? 'demo-me' : m![1]!;
    if (s.blocked.has(uid)) throw notFound('Timeline not available');
    return {
      user: userFor(uid),
      entries: [],
      nextCursor: null,
    } satisfies BadgeTimelineResponse;
  }
  if (method === 'GET' && p === '/api/badges/race') {
    return {
      range: q.get('range') || '30d',
      dates: [],
      series: [],
      truncated: false,
    };
  }
  if (method === 'GET' && p === '/api/badges/unseen') return { badges: [], level: levelFor(650) };
  if (method === 'POST' && p === '/api/badges/seen') return { ok: true };
  if (method === 'PUT' && p === '/api/me/showcase') return { ok: true };
  if (method === 'GET' && p === '/api/notifications') {
    return { items: s.notifications, nextBefore: null } satisfies NotificationsPage;
  }
  if (method === 'GET' && p === '/api/notifications/unread-count') {
    return { count: s.notifications.filter((n) => !n.read).length };
  }
  if (method === 'POST' && (m = /^\/api\/notifications\/([^/]+)\/read$/.exec(p))) {
    const hit = s.notifications.find((n) => n.id === m![1]);
    if (hit) hit.read = true;
    return { ok: true };
  }
  if (method === 'POST' && p === '/api/notifications/read-all') {
    s.notifications.forEach((n) => (n.read = true));
    return { ok: true };
  }
  if (method === 'GET' && p === '/api/me/notification-prefs') {
    return { kinds: [] } satisfies NotificationPrefsResponse;
  }
  if (method === 'PUT' && p === '/api/me/notification-prefs') return { ok: true };
  if (method === 'GET' && p === '/api/push/config') return { webPush: null };
  if (method === 'POST' && p.startsWith('/api/push/')) return { ok: true };
  if (method === 'GET' && p === '/api/feed') return [];

  return { ok: true };
}
