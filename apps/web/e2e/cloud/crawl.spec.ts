import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Two friends use the main flows against Cor925's real rules, then every screen is opened and
 * checked for error banners, "isn't available" messages and console errors.
 */
const FIRESTORE = 'http://127.0.0.1:8180/v1/projects/demo-cor925/databases/(default)/documents';
const owner = { Authorization: 'Bearer owner' };

type Problem = { who: string; where: string; what: string };
const problems: Problem[] = [];
test.use({ actionTimeout: 8_000, navigationTimeout: 15_000 });
expect.configure({ timeout: 8_000 });

async function person(browser: Browser, sub: string, name: string): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript(
    ([s, n]) => {
      localStorage.setItem(
        'gauntlet.e2e.user',
        JSON.stringify({ sub: s, name: n, email: `${s}@example.com` }),
      );
    },
    [sub, name],
  );
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error')
      problems.push({
        who: sub,
        where: new URL(page.url()).pathname,
        what: `console: ${m.text().slice(0, 300)}`,
      });
  });
  page.on('pageerror', (e) =>
    problems.push({
      who: sub,
      where: new URL(page.url()).pathname,
      what: `pageerror: ${e.message.slice(0, 300)}`,
    }),
  );
  return page;
}

async function check(page: Page, who: string) {
  await page.waitForTimeout(1500);
  const where = new URL(page.url()).pathname;
  for (const sel of ['[role="alert"]', '.error']) {
    for (const t of await page.locator(sel).allInnerTexts())
      if (t.trim()) problems.push({ who, where, what: `${sel}: ${t.trim().slice(0, 300)}` });
  }
  const body = await page.locator('body').innerText();
  for (const bad of ["isn't available", 'Something went wrong', 'Invalid', 'undefined', 'NaN'])
    if (body.includes(bad)) problems.push({ who, where, what: `text contains "${bad}"` });
}

async function visit(page: Page, who: string, path: string) {
  await page.goto(path);
  await check(page, who);
}

async function step(page: Page, who: string, label: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    problems.push({
      who,
      where: label,
      what: `step failed: ${(e as Error).message.split('\n').slice(0, 3).join(' | ').slice(0, 400)}`,
    });
    await page
      .screenshot({ path: `test-results/crawl-${label.replace(/\W+/g, '-')}.png` })
      .catch(() => undefined);
  }
  await check(page, who);
}

test('crawl', async ({ browser }) => {
  test.setTimeout(420_000);
  const alice = await person(browser, 'alice', 'Alice Tester');
  const bob = await person(browser, 'bob', 'Bob Tester');
  for (const p of [alice, bob]) {
    await p.goto('/login');
    await p.getByRole('button', { name: 'Continue with Google' }).click();
    await expect(p.getByRole('heading', { name: 'Today' })).toBeVisible();
  }

  // Friends: Alice's code (shown on her Friends screen), Bob adds it, Alice accepts.
  await step(alice, 'alice', 'friend code shown', async () => {
    await alice.goto('/friends');
    await alice.getByRole('button', { name: 'Add friend' }).click();
    await expect(alice.getByText(/Your friend code/)).toBeVisible();
  });
  const aliceCode = (
    await alice
      .getByText(/Your friend code/)
      .innerText()
      .catch(() => '')
  )
    .split(':')
    .pop()
    ?.trim();
  await step(bob, 'bob', 'add friend by code', async () => {
    expect(aliceCode).toBeTruthy();
    await bob.goto('/friends');
    await bob.getByRole('button', { name: 'Add friend' }).click();
    await bob.getByLabel('Friend code').fill(aliceCode!);
    await bob.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(bob.getByText(/Request sent|now friends/)).toBeVisible();
  });
  await step(alice, 'alice', 'accept friend request', async () => {
    await alice.goto('/friends');
    await alice
      .getByText('Requests')
      .click()
      .catch(() => undefined);
    await alice.getByRole('button', { name: 'Accept' }).first().click();
    await expect(alice.getByText('Bob Tester').first()).toBeVisible();
  });

  // Bob opens the app again (a cold start grants new friends "may invite me").
  await bob.reload();
  await bob.waitForTimeout(2500);
  // A challenge that invites Bob directly (the "Invalid UUID" bug).
  let invitedId = '';
  await step(alice, 'alice', 'challenge inviting a friend', async () => {
    await alice.goto('/c/new');
    await alice.getByRole('button', { name: /Step Week/ }).click();
    await alice.getByLabel('Invite Bob Tester').click();
    await alice.getByRole('button', { name: 'Start challenge' }).click();
    await expect(alice).toHaveURL(/\/c\/(?!new)[\w-]+$/);
    invitedId = new URL(alice.url()).pathname.split('/').pop()!;
  });
  await step(bob, 'bob', 'accept invited challenge', async () => {
    await bob.goto('/challenges');
    await bob.getByText('Step Week').first().click();
    await bob
      .getByRole('button', { name: /Accept/ })
      .first()
      .click();
    await expect(bob.getByText('Step Week').first()).toBeVisible();
  });
  await step(bob, 'bob', 'nudge', async () => {
    await bob.goto(`/c/${invitedId}`);
    await bob.getByRole('button', { name: 'Nudge' }).first().click();
    await bob.waitForTimeout(1000);
  });

  // A team challenge, Bob joins a team.
  let teamId = '';
  await step(alice, 'alice', 'team challenge', async () => {
    await alice.goto('/c/new');
    await alice.getByRole('button', { name: /Step Week/ }).click();
    await alice.getByText('Customize this challenge').click();
    await alice.getByText('Play in teams').click();
    await alice.getByLabel('Invite Bob Tester').click();
    await alice.getByRole('button', { name: 'Start challenge' }).click();
    await expect(alice).toHaveURL(/\/c\/(?!new)[\w-]+$/);
    teamId = new URL(alice.url()).pathname.split('/').pop()!;
  });
  await step(bob, 'bob', 'accept team challenge', async () => {
    await bob.goto(`/c/${teamId}`);
    await bob
      .getByRole('button', { name: /Accept|Join/ })
      .first()
      .click();
    const pick = bob.getByRole('button', { name: /Team|Join/ });
    if (await pick.count()) await pick.first().click();
    await bob.waitForTimeout(1500);
  });

  // Every screen, for both (profiles by their real ids, from the Friends list).
  await alice.goto('/friends');
  await alice.getByText('Bob Tester').first().click();
  const bobUid = new URL(alice.url()).pathname.split('/').pop()!;
  await bob.goto('/friends');
  await bob.getByText('Alice Tester').first().click();
  const aliceUid = new URL(bob.url()).pathname.split('/').pop()!;
  const paths = [
    '/',
    '/day',
    '/day/rings',
    '/challenges',
    '/c/new',
    `/c/${invitedId}`,
    `/c/${teamId}`,
    `/c/${invitedId}/result`,
    '/friends',
    `/u/${bobUid}`,
    `/u/${aliceUid}`,
    '/me/blocked',
    '/badges',
    '/badges/timeline',
    `/u/${bobUid}/badges`,
    '/trends',
    '/sources',
    '/sources/phone-apps',
    '/sources/phone-apps/steps',
    '/me',
    '/notifications',
    '/me/notifications',
    '/review/year',
  ];
  for (const p of paths) {
    await visit(alice, 'alice', p);
    await visit(bob, 'bob', p);
  }
  // Click through Me's links.
  await alice.goto('/me');
  for (const link of await alice
    .locator('a.item')
    .evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).pathname)))
    await visit(alice, 'alice', link);

  // Report and block.
  await step(bob, 'bob', 'report a person', async () => {
    await bob.goto('/friends');
    await bob.getByText('Alice Tester').first().click();
    await bob.getByRole('button', { name: 'Report', exact: true }).click();
    await bob.getByLabel('Spam or scam').check();
    await bob.getByRole('button', { name: 'Send report' }).click();
    await expect(bob.getByText('We review every report')).toBeVisible();
  });
  await step(bob, 'bob', 'report a challenge', async () => {
    await bob.goto(`/c/${invitedId}`);
    await bob.getByRole('button', { name: 'Report this challenge' }).click();
    await bob.getByLabel('Offensive or inappropriate name or text').check();
    await bob.getByLabel('Details').fill('Test report');
    await bob.getByRole('button', { name: 'Send report' }).click();
    await expect(bob.getByText('We review every report')).toBeVisible();
  });
  const reports = (await fetch(`${FIRESTORE}/reports`, { headers: owner }).then((r) =>
    r.json(),
  )) as {
    documents?: unknown[];
  };
  if ((reports.documents?.length ?? 0) !== 2)
    problems.push({
      who: 'bob',
      where: 'reports',
      what: `expected 2 reports, found ${reports.documents?.length ?? 0}`,
    });

  await step(alice, 'alice', 'block', async () => {
    await alice.goto('/friends');
    await alice.getByText('Bob Tester').first().click();
    await alice.getByRole('button', { name: 'Block', exact: true }).click();
    await expect(alice.getByText('Blocked Bob Tester')).toBeVisible();
    await alice.goto('/me/blocked');
    await expect(alice.getByText('Bob Tester')).toBeVisible();
    await alice.goto('/friends');
    await expect(alice.getByText('Crew · 0')).toBeVisible();
  });
  await step(bob, 'bob', 'blocked person cannot send a request', async () => {
    await bob.goto('/friends');
    await bob.getByRole('button', { name: 'Add friend' }).click();
    await bob.getByLabel('Friend code').fill(aliceCode!);
    await bob.getByRole('button', { name: 'Add', exact: true }).click();
    await bob.waitForTimeout(1500);
    const sent = await bob.getByText(/Request sent|now friends/).count();
    if (sent) throw new Error('a blocked person could still send a friend request');
    await expect(bob.getByText("You can't add this person.").first()).toBeVisible();
    await bob.reload();
  });
  await step(alice, 'alice', 'unblock', async () => {
    await alice.goto('/me/blocked');
    await alice.getByRole('button', { name: 'Unblock' }).click();
    await expect(alice.getByText("You haven't blocked anyone.")).toBeVisible();
  });

  const seen = new Set<string>();
  const out = problems.filter((p) => {
    const k = `${p.where}|${p.what}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  console.log(
    `CRAWL ${out.length} problems\n` +
      out.map((p) => `${p.who} ${p.where} :: ${p.what}`).join('\n'),
  );
  expect(out.map((p) => `${p.who} ${p.where} :: ${p.what}`)).toEqual([]);
});
