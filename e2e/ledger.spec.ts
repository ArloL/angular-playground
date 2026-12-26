import { expect, Page, test } from '@playwright/test';

test.use({ locale: 'en-US', timezoneId: 'Europe/Berlin' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-15T12:00:00+01:00'));
  await page.goto('');
});

async function enterNames(page: Page) {
  await page.getByTestId('name-input').first().fill('Robin');
  await page.getByTestId('name-input').last().fill('Sam');
  await page.getByTestId('save-people-button').click();
}

async function addExpense(page: Page, amount: string, note: string) {
  await page.getByTestId('amount-input').fill(amount);
  await page.getByTestId('note-input').fill(note);
  await page.getByTestId('save-expense-button').click();
  await expect(page.getByTestId('amount-input')).toHaveValue('');
}

test('first start', async ({ page }) => {
  await expect(page.getByTestId('name-input')).toHaveCount(2);
  await expect(page).toHaveScreenshot('first-start.png');

  await enterNames(page);
  await expect(page.getByTestId('balance')).toContainText('0.00');
  await expect(page).toHaveScreenshot('home-empty.png');

  await page.reload();
  await expect(page.getByTestId('balance')).toBeVisible();
});

test('an added expense is still there after a reload', async ({ page }) => {
  await enterNames(page);
  await page.getByTestId('category-dining-button').click();
  await addExpense(page, '25,01', 'Pizza');
  await page.getByTestId('payer-button').last().click();
  await page.getByTestId('date-input').fill('2026-03-14');
  await page.getByTestId('category-transit-button').click();
  await addExpense(page, '8.40', 'Bus tickets');

  await page.reload();
  await expect(page.getByTestId('expense-link')).toHaveText([
    /Pizza.*Robin.*25\.01.*\+12\.50/s,
    /Bus tickets.*Sam.*8\.40.*−4\.20/s,
  ]);
  await expect(page.getByTestId('balance')).toContainText('8.30');
  await expect(page).toHaveScreenshot('home.png', { fullPage: true });
});

test('edits every field of an expense', async ({ page }) => {
  await enterNames(page);
  await addExpense(page, '10', 'Bread');
  await page.getByTestId('expense-link').click();

  await expect(page.getByTestId('amount-input')).toHaveValue('10.00');
  await page.getByTestId('amount-input').fill('30');
  await page.getByTestId('category-car-button').click();
  await page.getByTestId('note-input').fill('Fuel');
  await page.getByTestId('payer-button').last().click();
  await page.getByTestId('date-input').fill('2026-02-28');
  await page.getByTestId('split-exact-button').click();
  await page.getByTestId('share-input').first().fill('12');
  await expect(page.getByTestId('share-input').last()).toHaveAttribute(
    'placeholder',
    '18.00',
  );
  await expect(page).toHaveScreenshot('edit.png', { fullPage: true });
  await page.getByTestId('save-expense-button').click();

  await expect(page.getByTestId('expense-link')).toContainText('Fuel');
  await page.reload();
  await expect(page.getByTestId('entries')).toContainText('Sat, Feb 28');
  await expect(page.getByTestId('balance')).toContainText('12.00');
  await page.getByTestId('expense-link').click();
  await expect(page.getByTestId('share-input').first()).toHaveAttribute(
    'placeholder',
    '12.00',
  );
  await expect(page.getByTestId('category-car-button')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('deletes an expense only after asking', async ({ page }) => {
  await enterNames(page);
  await addExpense(page, '10', 'Bread');
  await page.getByTestId('expense-link').click();
  await page.getByTestId('delete-button').click();
  await page.getByTestId('cancel-button').click();
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);

  await page.getByTestId('delete-button').click();
  await expect(page).toHaveScreenshot('delete.png');
  await page.getByTestId('confirm-button').click();
  await expect(page.getByTestId('balance')).toContainText('0.00');
  await page.reload();
  await expect(page.getByTestId('balance')).toBeVisible();
  await expect(page.getByTestId('expense-link')).toHaveCount(0);
});

test('settles up, and a payment can be deleted', async ({ page }) => {
  await enterNames(page);
  await addExpense(page, '10', 'Bread');
  // Entries of the same millisecond have no fixed order.
  await page.clock.setFixedTime(new Date('2026-03-15T12:01:00+01:00'));
  await page.getByTestId('settle-button').click();
  await expect(page).toHaveScreenshot('settle.png');
  await page.getByTestId('confirm-button').click();
  await expect(page.getByTestId('settle-button')).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId('balance')).toContainText('0.00');
  await expect(page.getByTestId('payment-link')).toContainText('5.00');
  await expect(page).toHaveScreenshot('settled.png');
  await page.getByTestId('payment-link').click();
  await page.getByTestId('delete-button').click();
  await page.getByTestId('confirm-button').click();
  await expect(page.getByTestId('balance')).toContainText('5.00');
  await expect(page.getByTestId('payment-link')).toHaveCount(0);
});

test('starting balance, corrected and exported', async ({ page }) => {
  await enterNames(page);
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('opening-input').fill('42');
  await expect(page.getByTestId('save-opening-button')).toBeDisabled();
  await expect(page.getByTestId('opening-standing')).toHaveCount(0);
  await page.getByTestId('debtor-button').first().click();
  await expect(page.getByTestId('opening-standing')).toHaveText(
    /Robin\s*−42\.00.*Sam\s*\+42\.00/,
  );
  await expect(page.getByTestId('opening-preview')).toHaveText(
    /Robin\s*−42\.00.*Sam\s*\+42\.00/,
  );
  await page.getByTestId('debtor-button').last().click();
  await expect(page.getByTestId('opening-preview')).toHaveText(
    /Robin\s*\+42\.00.*Sam\s*−42\.00/,
  );
  await page.getByTestId('save-opening-button').click();
  await expect(page.getByTestId('save-opening-button')).toBeDisabled();
  await page.getByTestId('opening-input').fill('24.50');
  await page.getByTestId('save-opening-button').click();
  await expect(page.getByTestId('save-opening-button')).toBeDisabled();
  await expect(page).toHaveScreenshot('settings.png', { fullPage: true });

  const download = page.waitForEvent('download');
  await page.getByTestId('export-button').click();
  expect((await download).suggestedFilename()).toBe('apezzi-2026-03-15.json');

  await page.reload();
  await page.getByTestId('nav-home').click();
  await expect(page.getByTestId('balance')).toHaveText(
    /Robin\s*\+24\.50.*Sam\s*−24\.50/,
  );
  await expect(page.getByTestId('opening-link')).toContainText('−24.50');
});

test(
  'the done key closes the keyboard and saves nothing',
  {
    tag: '@keyboard',
  },
  async ({ page }) => {
    await enterNames(page);
    for (const field of ['amount-input', 'note-input']) {
      await page.getByTestId(field).tap();
      await page.keyboard.type('31');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId(field)).not.toBeFocused();
      await expect(page.getByTestId(field)).toHaveValue('31');
    }
    await page.getByTestId('payer-button').last().tap();
    await page.getByTestId('save-expense-button').tap();
    await expect(page.getByTestId('expense-link')).toHaveCount(1);
    await expect(page.getByTestId('expense-link')).toContainText('−15.50');
  },
);

test(
  'typing a share replaces the one shown',
  {
    tag: '@keyboard',
  },
  async ({ page }) => {
    await enterNames(page);
    await page.getByTestId('amount-input').fill('60');
    await page.getByTestId('split-exact-button').tap();
    await page.getByTestId('share-input').first().tap();
    await page.keyboard.type('0');
    await page.getByTestId('save-expense-button').tap();
    await expect(page.getByTestId('expense-link')).toContainText('+60.00');

    await page.getByTestId('expense-link').tap();
    await page.getByTestId('share-input').last().tap();
    await page.keyboard.type('20');
    await page.getByTestId('save-expense-button').tap();
    await expect(page.getByTestId('expense-link')).toContainText('+20.00');
  },
);

test('an edit leaves alone what was changed elsewhere', async ({ page }) => {
  await enterNames(page);
  await addExpense(page, '10', 'Bread');
  await page.getByTestId('expense-link').click();
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.getByTestId('amount-input').fill('20');
  await other.getByTestId('save-expense-button').click();
  await expect(other.getByTestId('expense-link')).toContainText('20.00');

  await page.getByTestId('note-input').fill('Rolls');
  await page.getByTestId('save-expense-button').click();
  await expect(page.getByTestId('expense-link')).toContainText('Rolls');
  await expect(page.getByTestId('expense-link')).toContainText('20.00');
});

test(
  'the list keeps its place after an edit',
  { tag: '@keyboard' },
  async ({ page }) => {
    await enterNames(page);
    for (let day = 1; day <= 12; day++) {
      const date = `2026-03-${String(day).padStart(2, '0')}`;
      await page.getByTestId('date-input').fill(date);
      await addExpense(page, '10', `Day ${day}.`);
    }
    const entry = page.getByTestId('expense-link').filter({ hasText: 'Day 3.' });
    await entry.scrollIntoViewIfNeeded();
    const place = await page.evaluate(() => window.scrollY);
    expect(place).toBeGreaterThan(300);
    await entry.click();
    await page.getByTestId('note-input').fill('Rolls');
    await page.getByTestId('save-expense-button').click();
    await expect(
      page.getByTestId('expense-link').filter({ hasText: 'Rolls' }),
    ).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(place, -1);
  },
);

test(
  'the entry form keeps what was typed until it is saved',
  { tag: '@storage' },
  async ({ page }) => {
    await enterNames(page);
    await page.getByTestId('amount-input').fill('30');
    await page.getByTestId('category-car-button').click();
    await page.getByTestId('note-input').fill('Fuel');
    await page.getByTestId('payer-button').last().click();
    await page.getByTestId('date-input').fill('2026-03-14');
    await page.getByTestId('split-exact-button').click();
    await page.getByTestId('share-input').first().fill('12');

    const isKept = async (window: Page) => {
      await expect(window.getByTestId('amount-input')).toHaveValue('30');
      await expect(window.getByTestId('category-car-button')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(window.getByTestId('note-input')).toHaveValue('Fuel');
      await expect(window.getByTestId('payer-button').last()).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(window.getByTestId('date-input')).toHaveValue('2026-03-14');
      await expect(window.getByTestId('share-input').first()).toHaveValue('12');
    };
    await page.getByTestId('nav-settings').click();
    await page.getByTestId('nav-home').click();
    await isKept(page);
    await page.reload();
    await isKept(page);

    // The app is dropped and started again.
    const again = await page.context().newPage();
    await page.close();
    await again.goto('');
    await isKept(again);
    await again.getByTestId('save-expense-button').click();
    await expect(again.getByTestId('expense-link')).toContainText('−12.00');
    await expect(again.getByTestId('amount-input')).toHaveValue('');
    await again.reload();
    await expect(again.getByTestId('expense-link')).toHaveCount(1);
    await expect(again.getByTestId('amount-input')).toHaveValue('');
  },
);

test(
  'two windows keep a form each',
  { tag: '@storage' },
  async ({ page, context }) => {
    await enterNames(page);
    await page.getByTestId('amount-input').fill('30');
    const other = await context.newPage();
    await other.goto('');
    await expect(other.getByTestId('amount-input')).toHaveValue('');
    await other.getByTestId('amount-input').fill('7');

    for (let round = 0; round < 5; round++) {
      await page.reload();
      await expect(page.getByTestId('amount-input')).toHaveValue('30');
      await other.reload();
      await expect(other.getByTestId('amount-input')).toHaveValue('7');
    }
    // Not the later one, though its window is gone.
    await other.close();
    await page.reload();
    await expect(page.getByTestId('amount-input')).toHaveValue('30');

    const next = await context.newPage();
    await next.goto('');
    await expect(next.getByTestId('amount-input')).toHaveValue('7');
    await next.getByTestId('save-expense-button').click();
    await expect(next.getByTestId('amount-input')).toHaveValue('');
    await page.reload();
    await expect(page.getByTestId('amount-input')).toHaveValue('30');
  },
);

test('icons are served, and not from the /icons/ that Apache claims', async ({
  request,
}) => {
  const manifest = await (await request.get('manifest.webmanifest')).json();
  for (const { src } of manifest.icons) {
    expect(src).not.toMatch(/^icons\//);
    const response = await request.get(src);
    expect(response.headers()['content-type']).toBe('image/png');
  }
});
