import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { doc, setDoc } from 'firebase/firestore';
import { createTestEnvironment, seed } from './support/app';

/** A date far enough ahead that the "upcoming" filter cannot hide it as the calendar moves. */
const futureDate = (() => {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return date.toISOString().slice(0, 10);
})();

test('the public page carries no signed-in experience and loads it on demand', async ({ page }) => {
  const environment = await createTestEnvironment();
  await environment.clearFirestore();
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Make room for the cup.' })).toBeVisible();
  await expect(page.getByText('No dates announced yet.')).toBeVisible();
  // An unpublished schedule must still offer a next step that holds nothing.
  await expect(page.getByRole('link', { name: 'Join the interest list' })).toBeVisible();

  // The signed-in module must not be fetched by an anonymous visitor. The dev server
  // serves the module path, so this checks the module itself rather than a built chunk name.
  expect(requests.some((url) => url.includes('/LearnerAccess'))).toBe(false);
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Learner access' }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  expect(requests.some((url) => url.includes('/LearnerAccess'))).toBe(true);

  await environment.cleanup();
});

test('the public page and the sign-in page have no serious accessibility violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Make room for the cup.' })).toBeVisible();
  const home = await new AxeBuilder({ page }).analyze();
  expect(home.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);

  await page.getByRole('link', { name: 'Learner access' }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  const access = await new AxeBuilder({ page }).analyze();
  expect(access.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
});

test('on a phone the next table is the first screen and the menu is one large target', async ({ page }) => {
  const environment = await createTestEnvironment();
  await environment.clearFirestore();
  await seed(environment, async (database) => {
    await setDoc(doc(database, 'public_schedule', 'current'), {
      items: [
        {
          id: 'phone-check',
          offeringId: 'cupping',
          title: 'Evening table',
          date: futureDate,
          time: '7:30 pm',
          venue: 'Noice, after hours',
          status: 'limited',
          note: '',
        },
      ],
      updatedAt: new Date(),
    });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const card = page.getByRole('region', { name: 'The next table', exact: true });
  await expect(card).toBeVisible();

  // The primary action must be inside the first screen without a scroll.
  const callToAction = await card.getByRole('link', { name: 'Ask about this table' }).boundingBox();
  expect(callToAction).not.toBeNull();
  expect((callToAction?.y ?? 0) + (callToAction?.height ?? 0)).toBeLessThanOrEqual(844);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // The header is one 44px disclosure whose rows are 56px, and Escape returns focus to it.
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true');
  const rows = await page
    .locator('#primary-nav a, #primary-nav button')
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((height) => height >= 44)).toBe(true);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();

  await environment.cleanup();
});
