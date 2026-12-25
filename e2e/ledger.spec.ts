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
  await expect(page.getByTestId('share-input').last()).toHaveValue('18.00');
  await expect(page).toHaveScreenshot('edit.png', { fullPage: true });
  await page.getByTestId('save-expense-button').click();

  await expect(page.getByTestId('expense-link')).toContainText('Fuel');
  await page.reload();
  await expect(page.getByTestId('entries')).toContainText('Sat, Feb 28');
  await expect(page.getByTestId('balance')).toContainText('12.00');
  await page.getByTestId('expense-link').click();
  await expect(page.getByTestId('share-input').first()).toHaveValue('12.00');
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
  await page.getByTestId('settle-button').click();
  await expect(page).toHaveScreenshot('settle.png');
  await page.getByTestId('confirm-button').click();
  await expect(page.getByTestId('settle-button')).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId('balance')).toContainText('0.00');
  await expect(page.getByTestId('payment-link')).toContainText('5.00');
  await page.getByTestId('payment-link').click();
  await page.getByTestId('delete-button').click();
  await page.getByTestId('confirm-button').click();
  await expect(page.getByTestId('balance')).toContainText('5.00');
  await expect(page.getByTestId('payment-link')).toHaveCount(0);
});

test('starting balance, corrected and exported', async ({ page }) => {
  await enterNames(page);
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('debtor-button').last().click();
  await page.getByTestId('opening-input').fill('42');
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
  await expect(page.getByTestId('balance')).toContainText('24.50');
  await expect(page.getByTestId('opening-link')).toContainText('24.50');
});
