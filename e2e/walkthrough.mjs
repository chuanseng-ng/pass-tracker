/**
 * End-to-end walk-through at phone size, with made-up data.
 *
 *   BASE_URL=http://localhost:5173 SCREENS_DIR=e2e/screens npm run e2e
 *
 * Needs the app running at BASE_URL and Playwright with Chromium available
 * (`npm i -D playwright && npx playwright install chromium`); Playwright is
 * deliberately not a dependency of the app. It creates a group, adds gyms
 * and purchases, logs uses by other members, checks the debt on Settle up,
 * records a repayment, and saves a screenshot of each of the seven screens.
 * It exits non-zero on the first thing that is not as expected.
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const OUT = process.env.SCREENS_DIR ?? 'e2e/screens';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
// COLOR_SCHEME=dark runs the same walk-through with the device set to dark mode.
const colorScheme = process.env.COLOR_SCHEME === 'dark' ? 'dark' : 'light';
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-SG', colorScheme });
const page = await context.newPage();
page.setDefaultTimeout(10_000);
const problems = [];
page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
});
page.on('dialog', (dialog) => dialog.accept());

let step = 0;
const done = (text) => console.log(`  ${String(++step).padStart(2)}. ${text}`);
const VIEWPORT = { width: 390, height: 844 };
/** Screenshot at phone width; the viewport grows so a long screen is captured whole. */
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: VIEWPORT.width, height: Math.max(VIEWPORT.height, height) });
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  await page.setViewportSize(VIEWPORT);
};
const expectText = async (text) => {
  await page.getByText(text, { exact: false }).first().waitFor();
};
const radio = (name) => page.getByRole('radio', { name, exact: true });
const tab = (name) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true });

async function addGym(name, days, outlets, colour) {
  await tab('Settings').click();
  await page.getByRole('link', { name: 'Add a gym' }).click();
  await page.getByLabel('Gym name').fill(name);
  if (days) await page.getByLabel('Default validity (days)').fill(String(days));
  const colours = page.getByRole('radiogroup', { name: 'Colour' });
  if ((await colours.getByRole('radio', { name: 'Automatic' }).getAttribute('aria-checked')) !== 'true') {
    throw new Error('A new gym did not start on the automatic colour');
  }
  if (colour) await colours.getByRole('radio', { name: colour, exact: true }).click();
  for (const outlet of outlets) {
    await page.getByLabel('New outlet name').fill(outlet);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Save gym' }).click();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
}

try {
  // --- create a group -----------------------------------------------------
  await page.goto(BASE_URL);
  await page.getByLabel('Group name').fill('Weekend Climbers');
  await page.getByRole('button', { name: 'Add another person' }).click();
  await page.getByRole('button', { name: 'Add another person' }).click();
  for (const [index, name] of ['Ana', 'Ben', 'Cho', 'Dev'].entries()) {
    await page.getByLabel(`Person ${index + 1}`).fill(name);
  }
  await page.getByRole('button', { name: 'Create group' }).click();
  await expectText('Weekend Climbers is ready');
  const link = await page.getByLabel('Group link').inputValue();
  if (!/\/g\/[0-9a-f]{64}$/.test(link)) throw new Error(`Share link looks wrong: ${link}`);
  await page.getByRole('link', { name: 'Open the group' }).click();
  done('Created a group; share link has a 64-character token');

  await page.getByRole('heading', { name: 'Who are you?' }).waitFor();
  await page.getByRole('button', { name: 'Ana', exact: true }).click();
  await page.getByRole('button', { name: 'Viewing as Ana' }).waitFor();
  done('Chose "Ana" as this device\'s member');

  // --- gyms ----------------------------------------------------------------
  await addGym('Boulder Hall', 365, ['East', 'West', 'Harbour']);
  await addGym('Cliff Lab', 90, ['Central', 'Quay']);
  await addGym('Granite Co', null, ['Depot'], 'Purple');
  await addGym('Chalk Room', null, []);
  await addGym('Summit Yard', null, []);
  // The colour picked for Granite Co was saved; the others stay on automatic.
  await page.getByRole('link', { name: /Granite Co/ }).click();
  await page.getByRole('heading', { name: 'Edit gym' }).waitFor();
  if ((await radio('Purple').getAttribute('aria-checked')) !== 'true') throw new Error('The gym colour was not saved');
  await page.getByRole('link', { name: 'Cancel' }).click();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  done('Added five gyms with outlets and default validity');

  // --- purchases -------------------------------------------------------------
  await tab('Home').click();
  await page.getByRole('link', { name: 'Add purchase' }).click();
  await radio('Boulder Hall').click();
  await radio('East').click();
  await radio('Ana').click();
  await page.getByLabel('Number of passes').fill('10');
  await page.getByLabel('Total paid (S$)').fill('174.50');
  await expectText('S$17.45 per pass. This is what others repay when they use one.');
  await expectText("Expiry is pre-filled from Boulder Hall's default of 365 days.");
  if (!(await page.getByLabel('Expires on').inputValue())) throw new Error('Expiry was not pre-filled');
  await shot('3-add-purchase');
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  await expectText('of 10 left');
  done('Added a purchase: 10 Boulder Hall passes for S$174.50, expiry pre-filled from 365 days');

  // A second, short-dated batch for Ana so "Expiring soon" shows.
  await page.getByRole('link', { name: 'Add purchase' }).click();
  await radio('Cliff Lab').click();
  await radio('Quay').click();
  await page.getByLabel('Number of passes').fill('5');
  await page.getByLabel('Total paid (S$)').fill('100');
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  await expectText('Expiring soon');

  // Cho buys a batch with no price and no expiry.
  await page.getByRole('link', { name: 'Add purchase' }).click();
  await radio('Granite Co').click();
  await radio('Cho').click();
  await page.getByLabel('Number of passes').fill('8');
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  done('Added a short-dated batch and an unpriced batch owned by Cho');

  // --- uses ------------------------------------------------------------------
  await page.getByRole('link', { name: 'Log a use' }).click();
  await radio('Boulder Hall').click();
  await radio('West').click();
  await radio('Ana · 10 left').click();
  await radio('Ben').click();
  await page.getByRole('button', { name: 'One more pass' }).click();
  await expectText('Ben will owe Ana S$34.90 for these 2 passes.');
  await shot('2-log-use');
  done('Use form shows the live note "Ben will owe Ana S$34.90 for these 2 passes."');

  // Overdraw is blocked with a reason.
  for (let i = 0; i < 9; i++) await page.getByRole('button', { name: 'One more pass' }).click();
  await expectText('Ana has only 10 Boulder Hall passes available');
  const disabled = await page.getByRole('button', { name: 'Save use' }).getAttribute('aria-disabled');
  if (disabled !== 'true') throw new Error('Save was not blocked for an overdraw');
  for (let i = 0; i < 9; i++) await page.getByRole('button', { name: 'One fewer pass' }).click();
  done('An 11-pass use against 10 passes is blocked and explained');

  await page.getByRole('button', { name: 'Save use' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  await expectText('of 10 left');
  await expectText('from Ben');
  done('Logged a use: Ben used 2 of Ana\'s passes; Home shows S$34.90 owed from Ben');

  // Ana uses one of her own, and one of Cho's unpriced passes.
  await page.getByRole('link', { name: 'Log a use' }).click();
  await radio('Ana · 8 left').click();
  await radio('Ana').click();
  await expectText('Nobody owes anything');
  await page.getByRole('button', { name: 'Save use' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();

  await page.getByRole('link', { name: 'Log a use' }).click();
  await radio('Granite Co').click();
  await radio('Cho · 8 left').click();
  await expectText('the price of that batch isn’t set yet');
  await page.getByRole('button', { name: 'Save use' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  done('Logged an own-pass use and a use of an unpriced batch');

  // "New purchase: buy passes and use them now" returns with the buyer selected.
  await page.getByRole('link', { name: 'Log a use' }).click();
  await radio('Chalk Room').click();
  await page.getByRole('link', { name: 'New purchase: buy passes and use them now' }).click();
  await page.getByRole('heading', { name: 'Add purchase' }).waitFor();
  await radio('Dev').click();
  await page.getByLabel('Number of passes').fill('3');
  await page.getByLabel('Total paid (S$)').fill('60');
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await page.getByRole('heading', { name: 'Log a use' }).waitFor();
  if ((await radio('Dev · 3 left').getAttribute('aria-checked')) !== 'true') throw new Error('Buyer was not preselected after the purchase');
  await expectText('Ana will owe Dev S$20.00 for this pass.');
  await page.getByRole('button', { name: 'Save use' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  done('"New purchase: buy and use now" returned to the use form with the buyer preselected');

  // --- settle up ---------------------------------------------------------------
  await tab('Settle up').click();
  const benCard = page.locator('.card', { hasText: 'Ben owes Ana' });
  await benCard.getByText('S$34.90').waitFor();
  await benCard.getByText('2 Boulder Hall passes at S$17.45').waitFor();
  done('Settle up shows "Ben owes Ana S$34.90" (2 Boulder Hall passes at S$17.45)');

  await benCard.getByRole('link', { name: 'Record repayment' }).click();
  await page.getByRole('heading', { name: 'Record repayment' }).waitFor();
  await page.getByLabel('Amount (S$)').fill('17.45');
  await page.getByRole('button', { name: 'Save repayment' }).click();
  await page.getByRole('heading', { name: 'Settle up' }).waitFor();
  await page.locator('.card', { hasText: 'Ben owes Ana' }).getByText('S$17.45', { exact: true }).waitFor();
  await expectText('Ben paid Ana');
  await expectText('Price not set for this batch');
  await shot('5-settle-up');
  done('Recorded a S$17.45 part repayment; Ben now owes Ana S$17.45');

  // --- remaining screens ---------------------------------------------------------
  await tab('History').click();
  await expectText('price and expiry not set');
  await shot('4-history');
  await page.getByLabel('Type').selectOption('purchase');
  if ((await page.locator('a.row').count()) !== 4) throw new Error('Purchase filter did not leave 4 purchases');
  done('History lists entries by month, flags the unpriced purchase, and filters by type');

  await tab('Settings').click();
  await expectText('Export everything as CSV');
  await shot('6-settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export everything as CSV' }).click();
  const file = await download;
  if (!file.suggestedFilename().endsWith('.csv')) throw new Error('CSV export did not download a .csv file');
  done(`Settings shows members, gyms and share link; CSV export downloaded ${file.suggestedFilename()}`);

  await tab('Home').click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  await shot('1-home');
  await page.getByRole('link', { name: 'Group overview' }).click();
  await page.getByRole('heading', { name: 'Group overview' }).waitFor();
  await expectText('Ana 7');
  await shot('7-group-overview');
  done('Home and Group overview show the recomputed balances');

  // The choice of member survives a reload (remembered on this device).
  await page.goto(link);
  await page.getByRole('button', { name: 'Viewing as Ana' }).waitFor();
  done('After reopening the share link the device still views as Ana');

  if (problems.length > 0) throw new Error(`Browser reported problems:\n${problems.join('\n')}`);
  console.log(`\nWALK-THROUGH PASSED (${step} steps). Screenshots in ${OUT}`);
} catch (error) {
  await page.screenshot({ path: join(OUT, 'failure.png'), fullPage: true }).catch(() => {});
  console.error(`\nWALK-THROUGH FAILED after step ${step}: ${error.message}`);
  if (problems.length > 0) console.error(problems.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
