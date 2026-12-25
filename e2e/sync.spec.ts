import {
  BrowserContextOptions,
  devices,
  expect,
  Page,
  test as base,
  webkit,
} from '@playwright/test';

/**
 * Two phones, an Android and an iPhone as far as the engines go, on the real
 * server/sync.php.
 */
const test = base.extend<{ robin: Page; sam: Page }>({
  robin: async ({ page }, use) => {
    await prepare(page);
    await use(page);
  },
  sam: async ({ baseURL, locale, timezoneId }, use) => {
    const { defaultBrowserType, ...iPhone } = devices['iPhone 13'];
    expect(defaultBrowserType).toBe('webkit');
    const browser = await webkit.launch();
    const options: BrowserContextOptions = {
      ...iPhone,
      viewport: { width: 393, height: 851 },
      baseURL,
      locale,
      timezoneId,
    };
    const context = await browser.newContext(options);
    const page = await context.newPage();
    await prepare(page);
    await use(page);
    await browser.close();
  },
});

test.use({ locale: 'en-US', timezoneId: 'Europe/Berlin' });

/** Polls every 5 s; a failed one is repeated after 7.5 s at the earliest. */
const ARRIVES = { timeout: 15_000 };

async function prepare(page: Page) {
  await page.clock.setFixedTime(new Date('2026-03-15T12:00:00+01:00'));
  // Neither has a share sheet here; the clipboard needs a permission.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) =>
          Object.assign(window, { copied: text }),
      },
    });
  });
}

async function enterNames(page: Page, first: string, second: string) {
  await page.goto('');
  await page.getByTestId('name-input').first().fill(first);
  await page.getByTestId('name-input').last().fill(second);
  await page.getByTestId('save-people-button').click();
}

async function share(page: Page): Promise<string> {
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('share-button').click();
  const link = await page.waitForFunction(
    () => (window as unknown as { copied?: string }).copied,
  );
  await page.getByTestId('nav-home').click();
  return (await link.jsonValue())!;
}

async function addExpense(page: Page, amount: string, note: string) {
  await page.getByTestId('amount-input').fill(amount);
  await page.getByTestId('note-input').fill(note);
  await page.getByTestId('save-expense-button').click();
  await expect(page.getByTestId('amount-input')).toHaveValue('');
}

function entry(page: Page, note: string) {
  return page.getByTestId('expense-link').filter({ hasText: note });
}

async function openShared(robin: Page, sam: Page) {
  await enterNames(robin, 'Robin', 'Sam');
  const link = await share(robin);
  await sam.goto(link);
  await sam.getByTestId('join-as-button').filter({ hasText: 'Sam' }).click();
  await expect(sam.getByTestId('balance')).toBeVisible();
}

test('one phone shares, the other joins and both keep up', async ({
  robin,
  sam,
}) => {
  test.slow();
  await enterNames(robin, 'Robin', 'Sam');
  await addExpense(robin, '10', 'Bread');
  await robin.getByTestId('nav-settings').click();
  await robin.getByTestId('opening-input').fill('42');
  await robin.getByTestId('debtor-button').last().click();
  await robin.getByTestId('save-opening-button').click();
  await expect(robin.getByTestId('save-opening-button')).toBeDisabled();
  const link = await share(robin);

  // Sam opens the link in the browser, where the app runs already.
  await sam.goto('');
  await sam.getByTestId('name-input').first().waitFor();
  await sam.evaluate((url) => (location.href = url), link);
  await expect(sam.getByTestId('join-as-button')).toHaveText(['Robin', 'Sam']);
  expect(sam.url()).not.toContain('join');
  await expect(sam).toHaveScreenshot('join.png');
  await sam.getByTestId('join-as-button').last().click();
  await expect(sam.getByTestId('balance')).toHaveText(
    /Sam\s*−47\.00.*Robin\s*\+47\.00/,
  );
  await sam.goBack().catch(() => null);
  expect(sam.url()).not.toContain('join');
  await sam.goto('');

  await test.step('add on both', async () => {
    await addExpense(sam, '20', 'Milk');
    await addExpense(robin, '30', 'Cheese');
    await expect(entry(robin, 'Milk')).toBeVisible(ARRIVES);
    await expect(entry(sam, 'Cheese')).toBeVisible(ARRIVES);
    for (const page of [robin, sam]) {
      await expect(page.getByTestId('balance')).toContainText('+52.00');
      await expect(page.getByTestId('sync-sign')).toHaveCount(0);
    }
  });

  await test.step('edit on both, different fields of one expense', async () => {
    await entry(robin, 'Milk').click();
    await entry(sam, 'Milk').click();
    await robin.getByTestId('amount-input').fill('24');
    await sam.getByTestId('note-input').fill('Oat milk');
    await robin.getByTestId('save-expense-button').click();
    // The form being filled in stays as it is.
    await sam.waitForTimeout(6_000);
    await expect(sam.getByTestId('note-input')).toHaveValue('Oat milk');
    await expect(sam.getByTestId('amount-input')).toHaveValue('20.00');
    await sam.getByTestId('save-expense-button').click();
    for (const page of [robin, sam]) {
      await expect(entry(page, 'Oat milk')).toContainText('24.00', ARRIVES);
    }
  });

  await test.step('delete', async () => {
    await entry(sam, 'Oat milk').click();
    await entry(robin, 'Oat milk').click();
    await robin.getByTestId('note-input').fill('Soy milk');
    await sam.getByTestId('delete-button').click();
    await sam.getByTestId('confirm-button').click();
    await expect(robin.getByTestId('expense-gone')).toBeVisible(ARRIVES);
    await expect(robin.getByTestId('note-input')).toHaveValue('Soy milk');
    await robin.getByTestId('nav-home').click();
    await expect(robin.getByTestId('expense-link')).toHaveCount(2);
  });

  await test.step('reload', async () => {
    for (const page of [robin, sam]) {
      await page.reload();
      await expect(page.getByTestId('balance')).toContainText('+62.00');
    }
    await addExpense(sam, '2', 'Salt');
    await expect(entry(robin, 'Salt')).toBeVisible(ARRIVES);
  });
});

test('offline changes arrive later, one settled balance counts once', async ({
  robin,
  sam,
}) => {
  test.slow();
  await openShared(robin, sam);
  await addExpense(robin, '10', 'Bread');
  await expect(entry(sam, 'Bread')).toBeVisible(ARRIVES);

  await robin.context().setOffline(true);
  await sam.context().setOffline(true);
  // Entries of the same millisecond have no fixed order.
  await sam.clock.setFixedTime(new Date('2026-03-15T12:01:00+01:00'));
  await addExpense(sam, '20', 'Milk');
  await expect(sam.getByTestId('sync-sign')).toHaveText('1', ARRIVES);
  await expect(sam).toHaveScreenshot('waiting.png');
  await expect(robin.getByTestId('sync-sign')).toHaveText('', ARRIVES);

  // Robin sees 5.00 open, Sam −5.00; both record a payment.
  for (const page of [robin, sam]) {
    await page.getByTestId('settle-button').click();
    await page.getByTestId('confirm-button').click();
    await expect(page.getByTestId('balance')).toContainText('0.00');
  }
  await robin.context().setOffline(false);
  await expect(robin.getByTestId('sync-sign')).toHaveCount(0, ARRIVES);
  await sam.context().setOffline(false);
  await expect(sam.getByTestId('sync-sign')).toHaveCount(0, ARRIVES);

  // One payment is left, and what it does not cover is open again.
  await expect(entry(robin, 'Milk')).toBeVisible(ARRIVES);
  for (const page of [robin, sam]) {
    await expect(page.getByTestId('payment-link')).toHaveCount(1);
    await expect(page.getByTestId('balance')).toHaveText(
      /Sam\s*\+10\.00|Robin\s*−10\.00/,
    );
  }
});

test('a pasted link replaces own expenses only after asking', async ({
  robin,
  sam,
}) => {
  await enterNames(robin, 'Robin', 'Sam');
  await addExpense(robin, '10', 'Bread');
  const link = await share(robin);

  await enterNames(sam, 'Sam', 'Robin');
  await addExpense(sam, '8', 'Trial');
  await addExpense(sam, '6', 'Trial');
  await sam.getByTestId('nav-settings').click();
  await sam.getByTestId('invite-input').fill('nonsense');
  await expect(sam.getByTestId('invite-input')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await sam.getByTestId('invite-input').fill(`Here: ${link}\n`);
  await sam.getByTestId('join-as-button').last().click();
  await expect(sam.getByTestId('replaced')).toContainText('2');
  await expect(sam.getByTestId('replacement')).toContainText('1');
  await expect(sam).toHaveScreenshot('replace.png');

  await sam.getByTestId('cancel-button').click();
  await sam.getByTestId('leave-button').click();
  await sam.getByTestId('nav-home').click();
  await expect(entry(sam, 'Trial')).toHaveCount(2);

  await sam.getByTestId('nav-settings').click();
  await sam.getByTestId('invite-input').fill(link);
  await sam.getByTestId('join-as-button').last().click();
  await sam.getByTestId('confirm-button').click();
  await expect(entry(sam, 'Bread')).toBeVisible();
  await expect(entry(sam, 'Trial')).toHaveCount(0);
  await robin.waitForTimeout(6_000);
  await expect(robin.getByTestId('expense-link')).toHaveCount(1);
});

test('two phones that both shared end up in one ledger', async ({
  robin,
  sam,
}) => {
  test.slow();
  const phones = [robin, sam];
  await enterNames(robin, 'Robin', 'Sam');
  await enterNames(sam, 'Sam', 'Robin');
  const links = [await share(robin), await share(sam)];

  await test.step('each opens the link of the other', async () => {
    for (const [index, page] of phones.entries()) {
      await page.getByTestId('nav-settings').click();
      await page.getByTestId('invite-input').fill(links[1 - index]);
      await expect(page.getByTestId('join-view')).toBeVisible();
    }
  });

  // Which of them stays depends on the random spaces.
  const robinStays = await robin.getByTestId('crossed').isVisible();
  const [stays, moves] = robinStays ? [robin, sam] : [sam, robin];
  await expect(stays.getByTestId('crossed')).toBeVisible();
  await expect(stays.getByTestId('join-as-button')).toHaveCount(0);
  await stays.reload();
  await stays.getByTestId('nav-home').click();
  await moves
    .getByTestId('join-as-button')
    .filter({ hasText: robinStays ? 'Sam' : 'Robin' })
    .click();
  await expect(moves.getByTestId('balance')).toBeVisible();

  await addExpense(robin, '10', 'Bread');
  await addExpense(sam, '20', 'Milk');
  await expect(entry(robin, 'Milk')).toBeVisible(ARRIVES);
  await expect(entry(sam, 'Bread')).toBeVisible(ARRIVES);
});

test('an expense half typed while a second window joins', async ({
  robin,
  sam,
}) => {
  test.slow();
  await enterNames(robin, 'Robin', 'Sam');
  const link = await share(robin);
  await enterNames(sam, 'Sam', 'Robin');
  await sam.getByTestId('amount-input').fill('30');
  await sam.getByTestId('note-input').fill('Cheese');
  await sam.getByTestId('payer-button').filter({ hasText: 'Robin' }).click();

  const window = await sam.context().newPage();
  await window.goto(link);
  await window.getByTestId('join-as-button').filter({ hasText: 'Sam' }).click();
  await expect(window.getByTestId('balance')).toBeVisible();

  await expect(
    sam.getByTestId('payer-button').filter({ hasText: 'Robin' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await sam.getByTestId('save-expense-button').click();
  await expect(entry(robin, 'Cheese')).toContainText('+15.00', ARRIVES);
  await expect(entry(sam, 'Cheese')).toContainText('−15.00');
});
