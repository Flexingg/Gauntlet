import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Google Play / App Store screenshots from the real app against the Firebase emulators, with a few
 * friends and their scores seeded. Not part of CI; run it by hand:
 *   STORE_SHOTS=$PWD/../../store/screens scripts/e2e-cloud.sh store-screenshots
 * Phone shots are 1080x1920 (9:16).
 */
const OUT = process.env.STORE_SHOTS;
test.skip(!OUT, 'Set STORE_SHOTS to a folder to take store screenshots');
test.use({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3 });

const FIRESTORE = 'http://127.0.0.1:8180/v1/projects/demo-cor925/databases/(default)/documents';
const owner = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

async function person(browser: Browser, sub: string, name: string): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 3,
  });
  await context.addInitScript(
    ([s, n]) => {
      localStorage.setItem(
        'gauntlet.e2e.user',
        JSON.stringify({ sub: s, name: n, email: `${s}@example.com` }),
      );
      localStorage.setItem('gauntlet.display', JSON.stringify({ units: 'imperial' }));
    },
    [sub, name],
  );
  return context.newPage();
}

/** The shots stand in for the phone app, so drop what only the website shows. */
async function shot(page: Page, name: string) {
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    document.querySelectorAll('[aria-label="Get the app"]').forEach((e) => e.remove());
    document.querySelectorAll('button').forEach((b) => {
      if (b.textContent?.includes('Continue with Apple')) b.remove();
    });
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

async function adminGet(path: string) {
  const res = await fetch(`${FIRESTORE}/${path}`, { headers: owner });
  expect(res.ok).toBe(true);
  return (await res.json()) as {
    fields: Record<
      string,
      { stringValue?: string; arrayValue?: { values?: { stringValue: string }[] } }
    >;
  };
}

/** Write someone's daily step counts straight into the emulator (past the rules, as an admin). */
async function seedScores(
  challengeId: string,
  uid: string,
  name: string,
  daily: Record<string, number>,
) {
  const fields = {
    displayName: { stringValue: name },
    daily: {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(daily).map(([d, v]) => [d, { integerValue: String(v) }]),
        ),
      },
    },
    updated: { timestampValue: new Date().toISOString() },
  };
  const res = await fetch(`${FIRESTORE}/challenges/${challengeId}/scores/${uid}`, {
    method: 'PATCH',
    headers: owner,
    body: JSON.stringify({ fields }),
  });
  expect(res.ok).toBe(true);
}

function days(start: string, end: string): string[] {
  const out: string[] = [];
  for (
    let d = new Date(`${start}T12:00:00Z`);
    d <= new Date(`${end}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1)
  )
    out.push(d.toISOString().slice(0, 10));
  return out;
}

test('store screenshots', async ({ browser }) => {
  test.setTimeout(180_000);
  const me = await person(browser, 'jordan', 'Jordan Ellis');
  await me.goto('/login');
  await expect(me.getByRole('heading', { name: 'Gauntlet' })).toBeVisible();
  await shot(me, '01-welcome');
  await me.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(me.getByRole('heading', { name: 'Today' })).toBeVisible();

  await me.goto('/c/new');
  await expect(me.getByRole('button', { name: /Step Week/ })).toBeVisible();
  await shot(me, '02-templates');
  await me.getByRole('button', { name: /Step Week/ }).click();
  await me.getByRole('button', { name: 'Start challenge' }).click();
  await expect(me).toHaveURL(/\/c\/(?!new)[\w-]+$/);
  const id = new URL(me.url()).pathname.split('/').pop()!;
  const ch = await adminGet(`challenges/${id}`);
  const code = ch.fields.inviteCode?.stringValue;

  const friends: [string, string][] = [
    ['maya', 'Maya Reyes'],
    ['dre', 'Dre Thompson'],
    ['sam', 'Sam Kowalski'],
  ];
  for (const [sub, name] of friends) {
    const p = await person(browser, sub, name);
    await p.goto(`/j/${code}`);
    await p.getByRole('button', { name: 'Continue with Google' }).click();
    await expect(p.getByRole('button', { name: 'Accept challenge' })).toBeVisible();
    if (sub === 'maya') await shot(p, '04-invite');
    await p.getByRole('button', { name: 'Accept challenge' }).click();
    await expect(p).toHaveURL(new RegExp(`/c/${id}$`));
    await p.context().close();
  }

  // Everyone's steps so far: a believable, close race.
  const start = ch.fields.startDate?.stringValue ?? new Date().toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const span = days(start <= today ? start : today, today);
  const members = (await adminGet(`challenges/${id}`)).fields.members?.arrayValue?.values ?? [];
  const uids = members.map((m) => m.stringValue);
  const base = [11240, 12890, 9870, 8420];
  const names = ['Jordan Ellis', 'Maya Reyes', 'Dre Thompson', 'Sam Kowalski'];
  for (let i = 0; i < uids.length; i++) {
    const daily = Object.fromEntries(
      span.map((d, j) => [d, Math.round(base[i % 4]! * (0.82 + ((i * 7 + j * 13) % 9) * 0.045))]),
    );
    await seedScores(id, uids[i]!, names[i] ?? 'Friend', daily);
  }

  await me.reload();
  await expect(me.getByText(/Maya/).first()).toBeVisible();
  await shot(me, '03-standings');

  await me.goto('/challenges');
  await me.waitForLoadState('networkidle');
  await shot(me, '05-challenges');
});
