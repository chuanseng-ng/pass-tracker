/**
 * End-to-end check of a group with more than one currency, at phone size,
 * with made-up data.
 *
 *   BASE_URL=http://localhost:5173 SCREENS_DIR=e2e/screens npm run e2e:currencies
 *
 * Needs the same things as walkthrough.mjs. It creates a group whose main
 * currency is SGD, gives one gym MYR and another JPY, adds priced purchases
 * at each, logs uses by another member, and checks that Home and Settle up
 * keep the three amounts apart, that a repayment in MYR only reduces the MYR
 * debt, that a currency with no cents refuses decimals, and that a currency
 * locks once amounts are recorded in it. It exits non-zero on the first
 * thing that is not as expected. Set COLOR_SCHEME=dark for dark mode.
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5173';
const OUT = process.env.SCREENS_DIR ?? 'e2e/screens';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const colorScheme = process.env.COLOR_SCHEME === 'dark' ? 'dark' : 'light';
const VIEWPORT = { width: 390, height: 844 };
const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, locale: 'en-SG', colorScheme });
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
const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)} but found ${JSON.stringify(actual)}`);
  }
};
/** The amounts on Settle up's "X owes Y" cards, top to bottom. */
const debtAmounts = () => page.locator('.debt-card .debt-amount').allTextContents();
/** No horizontal overflow: nothing is clipped at phone width. */
const noOverflow = async (what) => {
  const wider = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (wider) throw new Error(`${what} is wider than the screen`);
};

async function addGym(name, currency, outlets = []) {
  await tab('Settings').click();
  await page.getByRole('link', { name: 'Add a gym' }).click();
  await page.getByLabel('Gym name').fill(name);
  const select = page.getByLabel('Currency', { exact: true });
  same(await select.inputValue(), '', 'A new gym did not start on the group currency');
  if (currency) await select.selectOption(currency);
  for (const outlet of outlets) {
    await page.getByLabel('New outlet name').fill(outlet);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
  }
  if (currency === 'MYR') {
    await expectText('Passes bought here are priced in Malaysian ringgit (MYR).');
    await noOverflow('The gym form');
    await shot('currency-gym-form');
  }
  await page.getByRole('button', { name: 'Save gym' }).click();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
}

async function addPurchase(gym, passes, label, amount, perPass) {
  await tab('Home').click();
  await page.getByRole('link', { name: 'Add purchase' }).click();
  await radio(gym).click();
  await radio('Ana').click();
  await page.getByLabel('Number of passes').fill(String(passes));
  await page.getByLabel(label, { exact: true }).fill(amount);
  await expectText(`${perPass} per pass. This is what others repay when they use one.`);
}

async function logUse(gym, owner, passes, note) {
  await tab('Home').click();
  await page.getByRole('link', { name: 'Log a use' }).click();
  await radio(gym).click();
  await radio(owner).click();
  await radio('Ben').click();
  for (let i = 1; i < passes; i++) await page.getByRole('button', { name: 'One more pass' }).click();
  await expectText(note);
  await page.getByRole('button', { name: 'Save use' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
}

try {
  // --- a group in SGD ---------------------------------------------------------
  await page.goto(`${BASE_URL}/?start`);
  await page.getByLabel('Group name').fill('Travelling Climbers');
  for (const [index, name] of ['Ana', 'Ben'].entries()) await page.getByLabel(`Person ${index + 1}`).fill(name);
  const main = page.getByLabel('Main currency');
  same(await main.inputValue(), 'SGD', 'The main currency did not default to SGD');
  same(await main.locator('option').count(), 19, 'The start page does not offer the 19 currencies');
  await noOverflow('The start page');
  await shot('currency-start');
  await page.getByRole('button', { name: 'Create group' }).click();
  await expectText('Travelling Climbers is ready');
  await page.getByRole('link', { name: 'Open the group' }).click();
  await page.getByRole('button', { name: 'Ana', exact: true }).click();
  await page.getByRole('button', { name: 'Viewing as Ana' }).waitFor();
  done('Created a group; the main currency is offered on the start page and defaults to SGD');

  // --- gyms: one on the group currency, one in MYR, one in JPY ------------------
  await addGym('Boulder Hall', null, ['East']);
  await addGym('KL Wall', 'MYR', ['Bukit']);
  await addGym('Tokyo Wall', 'JPY');
  await expectText('MYR · No default validity');
  await expectText('JPY · No default validity');
  // Nothing is recorded yet, so the main currency can still be changed.
  if (await page.getByLabel('Main currency').isDisabled()) throw new Error('The main currency was locked before anything was recorded');
  done('Added three gyms: Boulder Hall on the group currency, KL Wall in MYR, Tokyo Wall in JPY');

  // --- priced purchases at each -------------------------------------------------
  await addPurchase('Boulder Hall', 10, 'Total paid (S$)', '174.50', 'S$17.45');
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();

  await addPurchase('KL Wall', 10, 'Total paid (RM)', '225', 'RM 22.50');
  await expectText('KL Wall is priced in Malaysian ringgit (MYR), not the group’s SGD.');
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();

  // A currency with no cents refuses a decimal point, with a reason.
  await tab('Home').click();
  await page.getByRole('link', { name: 'Add purchase' }).click();
  await radio('Tokyo Wall').click();
  await radio('Ana').click();
  await page.getByLabel('Number of passes').fill('5');
  await page.getByLabel('Total paid (JP¥)', { exact: true }).fill('15000.50');
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await expectText('Japanese yen has no cents. Enter a whole amount like 3000, with no decimal point, or leave it blank.');
  await page.getByLabel('Total paid (JP¥)', { exact: true }).fill('15000');
  await expectText('JP¥3,000 per pass. This is what others repay when they use one.');
  // Switching gym switches the currency of the amount field, and back.
  await radio('KL Wall').click();
  await page.getByLabel('Total paid (RM)', { exact: true }).waitFor();
  await radio('Tokyo Wall').click();
  await page.getByLabel('Total paid (JP¥)', { exact: true }).waitFor();
  await noOverflow('Add purchase');
  await shot('currency-add-purchase');
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  done('Added priced purchases in S$, RM and JP¥; the amount field follows the gym, and yen refuses decimals');

  // --- uses by another member ------------------------------------------------------
  await logUse('Boulder Hall', 'Ana · 10 left', 2, 'Ben will owe Ana S$34.90 for these 2 passes.');
  await logUse('KL Wall', 'Ana · 10 left', 2, 'Ben will owe Ana RM 45.00 for these 2 passes.');
  await tab('Home').click();
  await page.getByRole('link', { name: 'Log a use' }).click();
  await radio('Tokyo Wall').click();
  await radio('Ana · 5 left').click();
  await radio('Ben').click();
  await expectText('Ben will owe Ana JP¥3,000 for this pass.');
  await shot('currency-log-use');
  await page.getByRole('button', { name: 'Save use' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  done('Logged uses by Ben at each gym; the live note is in the gym’s currency');

  // --- Home: one amount per currency --------------------------------------------------
  const owed = page.locator('.stat', { hasText: 'You are owed' });
  same(await owed.locator('.stat-value span').allTextContents(), ['S$34.90', 'JP¥3,000', 'RM 45.00'], 'Home, You are owed');
  await owed.getByText('from Ben').waitFor();
  same(await page.locator('.stat', { hasText: 'You owe' }).locator('.stat-value').textContent(), 'S$0.00', 'Home, You owe');
  await noOverflow('Home');
  await shot('currency-home');
  done('Home lists S$34.90, JP¥3,000 and RM 45.00 owed to Ana separately, with no total');

  // --- Settle up: one entry per pair per currency ------------------------------------------
  await tab('Settle up').click();
  await page.getByRole('heading', { name: 'Settle up' }).waitFor();
  same(await debtAmounts(), ['S$34.90', 'JP¥3,000', 'RM 45.00'], 'Settle up before the repayment');
  await expectText('2 KL Wall passes at RM 22.50');
  await expectText('1 Tokyo Wall pass at JP¥3,000');
  await expectText('Each currency is kept separate: nothing is converted');
  await noOverflow('Settle up');
  await shot('currency-settle-before');
  done('Settle up shows three separate "Ben owes Ana" entries: S$34.90, JP¥3,000, RM 45.00');

  // --- a repayment in MYR only touches the MYR debt -------------------------------------------
  await page.getByRole('link', { name: 'Record repayment in MYR' }).click();
  await page.getByRole('heading', { name: 'Record repayment' }).waitFor();
  same(await page.getByRole('radiogroup', { name: 'Currency' }).getByRole('radio').allTextContents(), ['SGD', 'MYR', 'JPY'], 'Repayment currencies');
  same(await radio('MYR').getAttribute('aria-checked'), 'true', 'The form did not open in the debt’s currency');
  same(await page.getByLabel('Amount (RM)').inputValue(), '45.00', 'Pre-filled repayment amount');
  await page.getByLabel('Amount (RM)').fill('50');
  await expectText('This is RM 5.00 more, so Ana would then owe Ben the difference.');
  await page.getByLabel('Amount (RM)').fill('20');
  await expectText('Ben owes Ana RM 45.00. Paying part of it is fine.');
  await noOverflow('The repayment form');
  await shot('currency-repayment-form');
  await page.getByRole('button', { name: 'Save repayment' }).click();
  await page.getByRole('heading', { name: 'Settle up' }).waitFor();
  same(await debtAmounts(), ['S$34.90', 'JP¥3,000', 'RM 25.00'], 'Settle up after a RM 20.00 repayment');
  await expectText('RM 20.00 already repaid');
  same(await page.locator('a.row', { hasText: 'Ben paid Ana' }).locator('.row-amount').allTextContents(), ['RM 20.00'], 'Recent repayments');
  await shot('currency-settle-after');
  done('Recorded RM 20.00: the MYR debt dropped to RM 25.00; the S$ and JP¥ debts did not move');

  // --- History and the gym lock ---------------------------------------------------------------
  await tab('History').click();
  await expectText('paid by Ana · RM 225.00');
  await expectText('paid by Ana · JP¥15,000');
  await expectText('paid by Ana · S$174.50');
  await shot('currency-history');

  await tab('Settings').click();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  await page.getByRole('link', { name: /KL Wall/ }).click();
  await page.getByRole('heading', { name: 'Edit gym' }).waitFor();
  if (!(await page.getByLabel('Currency', { exact: true }).isDisabled())) throw new Error('A gym with a priced purchase could still change currency');
  await expectText('Locked: this gym already has purchases with a price in Malaysian ringgit (MYR)');
  await shot('currency-gym-form-locked');
  await page.getByRole('link', { name: 'Cancel' }).click();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  if (!(await page.getByLabel('Main currency').isDisabled())) throw new Error('The main currency could still change after a priced purchase in it');
  await expectText('so the group’s main currency can no longer be changed');
  await noOverflow('Settings');
  await shot('currency-settings');
  done('History shows each price in its own currency; the gym’s and the group’s currency are locked, with the reason');

  // --- the CSV has the currency of each row -----------------------------------------------------
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export everything as CSV' }).click();
  const file = await download;
  const stream = await file.createReadStream();
  let csv = '';
  for await (const chunk of stream) csv += chunk;
  const lines = csv.trim().split('\r\n');
  const cells = (line) => line.split(',');
  const purchases = lines.filter((l) => l.startsWith('purchase,')).map((l) => [cells(l)[2], cells(l)[7], cells(l)[12]]);
  same(purchases.sort(), [['Boulder Hall', '174.50', 'SGD'], ['KL Wall', '225.00', 'MYR'], ['Tokyo Wall', '15000', 'JPY']], 'CSV purchases');
  same(lines.filter((l) => l.startsWith('repayment,')).map((l) => [cells(l)[11], cells(l)[12]]), [['20.00', 'MYR']], 'CSV repayment');
  same(lines.filter((l) => l.startsWith('use,')).map((l) => cells(l)[12]).sort(), ['JPY', 'MYR', 'SGD'], 'CSV uses');
  done('The CSV export gives each row its own currency: 174.50 SGD, 225.00 MYR, 15000 JPY, repayment 20.00 MYR');

  if (problems.length > 0) throw new Error(`Browser reported problems:\n${problems.join('\n')}`);
  console.log(`\nTWO-CURRENCY CHECK PASSED (${step} steps). Screenshots in ${OUT}`);
} catch (error) {
  await page.screenshot({ path: join(OUT, 'currency-failure.png'), fullPage: true }).catch(() => {});
  console.error(`\nTWO-CURRENCY CHECK FAILED after step ${step}: ${error.message}`);
  if (problems.length > 0) console.error(problems.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
