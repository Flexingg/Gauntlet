import { expect, test, type Page } from '@playwright/test';

const shots = process.env.SCREENSHOT_DIR;

async function snap(page: Page, name: string) {
  await page.waitForTimeout(300);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}

/** The quickest way in: no account, everything on this device. */
async function tryWithoutAccount(page: Page) {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Gauntlet' })).toBeVisible();
  await snap(page, 'welcome');
  await page.getByRole('button', { name: 'Try it without an account' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem('gauntlet.display'))
        localStorage.setItem('gauntlet.display', JSON.stringify({ units: 'metric' }));
    } catch {
      /* storage blocked */
    }
  });
});

test('a new visitor lands on the welcome screen', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Privacy Policy' })).toBeVisible();
});

test('trying it without an account opens Today', async ({ page }) => {
  await tryWithoutAccount(page);
  await expect(page.getByText('Sign in to compete')).toBeVisible();
  await snap(page, 'today-no-account');
});

test('friends and challenges ask for an account', async ({ page }) => {
  await tryWithoutAccount(page);
  await page.goto('/challenges');
  await expect(page.getByText('Sign in to compete with friends')).toBeVisible();
  await snap(page, 'challenges-no-account');
  await page.goto('/friends');
  await expect(page.getByText('Sign in to compete with friends')).toBeVisible();
});

test('data sources explain where numbers come from', async ({ page }) => {
  await tryWithoutAccount(page);
  await page.goto('/sources');
  await expect(page.getByRole('heading', { name: 'Data sources' })).toBeVisible();
  await expect(page.getByText('Your health data stays on this phone.')).toBeVisible();
  await snap(page, 'sources');
});

test('trends and profile open', async ({ page }) => {
  await tryWithoutAccount(page);
  await page.goto('/trends');
  await expect(page.getByRole('heading', { name: 'Trends' })).toBeVisible();
  await page.goto('/me');
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
  await expect(page.getByText('No account · on this phone only')).toBeVisible();
  await snap(page, 'profile-no-account');
});

test('leaving returns to the welcome screen', async ({ page }) => {
  await tryWithoutAccount(page);
  await page.goto('/me');
  await page.getByRole('button', { name: 'Leave' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('an invite link asks a new visitor to sign in to join', async ({ page }) => {
  await page.goto('/j/ABCD2345');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText("You've been challenged.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try it without an account' })).toHaveCount(0);
  await snap(page, 'welcome-invited');
});

test('try the demo opens populated Today and lets you block and unblock a creator', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByText('Weekend 100K')).toBeVisible();

  await page.getByText('Weekend 100K').click();
  await expect(page.getByRole('heading', { name: 'Weekend 100K' })).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Block creator' }).click();
  await expect(page).toHaveURL(/\/challenges$/);
  await expect(page.getByText('Weekend 100K')).toHaveCount(0);

  await page.getByRole('link', { name: 'Today' }).click();
  await page.getByRole('link', { name: 'Profile' }).first().click();
  await page.getByRole('link', { name: /Blocked people/ }).click();
  await expect(page.getByText('Maya Rivera')).toBeVisible();
  await page.getByRole('button', { name: 'Unblock' }).click();
  await expect(page.getByText('Maya Rivera')).toHaveCount(0);
});

test('sign in with email works with the reviewer demo credentials', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Sign in with email' }).click();
  await page.getByLabel('Email').fill('demo@gauntlet.cor925.com');
  await page.getByLabel('Password').fill('gauntlet-demo');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByText('Demo account.')).toBeVisible();

  // Clicking the Level pill opens Badges cleanly (no crash or "not available").
  await page.getByRole('link', { name: /Level \d+|Lv \d+/i }).click();
  await expect(page.getByRole('heading', { name: 'Badges' })).toBeVisible();
  await expect(page.getByTestId('level-card')).toBeVisible();

  // Clicking another user opens their Profile cleanly.
  await page.getByRole('link', { name: 'Friends' }).click();
  await page.getByRole('link', { name: /Dre Thomas/ }).click();
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
  await expect(page.getByText('Dre Thomas')).toBeVisible();
});
