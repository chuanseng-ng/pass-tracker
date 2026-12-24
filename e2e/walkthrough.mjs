/**
 * End-to-end walk-through at phone size, with made-up data.
 *
 *   BASE_URL=http://localhost:5173 SCREENS_DIR=e2e/screens npm run e2e
 *
 * Needs the app running at BASE_URL and Playwright with Chromium available
 * (`npm i -D playwright && npx playwright install chromium`); Playwright is
 * deliberately not a dependency of the app. It creates a group, adds gyms
 * and purchases, logs uses by other members, checks the debt on Settle up,
 * records a repayment, checks the Plan calendar of past climbing, and saves a
 * screenshot of each of the eight screens.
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
// VIEWPORT_WIDTH=360 runs it on a narrower phone.
const VIEWPORT = { width: Number(process.env.VIEWPORT_WIDTH) || 390, height: 844 };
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
/** The date `days` before today on this machine, as YYYY-MM-DD (0 = today). */
const daysAgo = (days) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const radio = (name) => page.getByRole('radio', { name, exact: true });
const tab = (name) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true });
/** The People chips at the top of Plan. */
const people = page.getByRole('group', { name: 'People' });
const chip = (name) => people.getByRole('button', { name, exact: true });
const chipsOn = () => people.locator('button[aria-pressed="true"]').allTextContents();
/**
 * The "Last climbed" grid as text: the column headings, then per row the
 * place, how long ago, and for each person "climbed" (a tick) or "not there".
 */
const gridOf = () =>
  page.evaluate(() => {
    const table = document.querySelector('table.visits');
    if (!table) return [];
    const spoken = (cell) => (cell.querySelector('.visually-hidden') ?? cell).textContent.trim();
    return [
      [...table.querySelectorAll('thead th')].map(spoken),
      ...[...table.querySelectorAll('tbody tr')].map((tr) => [
        tr.querySelector('.visits-name').textContent,
        tr.querySelector('th .sub').textContent.split(' · ')[1],
        ...[...tr.querySelectorAll('td')].map(spoken),
      ]),
    ];
  });
const sameGrid = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}, "Last climbed" reads: ${JSON.stringify(actual)}`);
};
/** The page itself must never scroll sideways; only the grid's card may. */
const noSidewaysScroll = async (what) => {
  const [content, width] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  if (content > width) throw new Error(`${what} scrolls sideways: ${content}px of content in ${width}px`);
};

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
  await expectText('Export entries as CSV');
  await shot('6-settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export entries as CSV' }).click();
  const file = await download;
  if (!file.suggestedFilename().endsWith('.csv')) throw new Error('CSV export did not download a .csv file');
  const sessionsDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export sessions as CSV' }).click();
  const sessionsFile = await sessionsDownload;
  if (!sessionsFile.suggestedFilename().endsWith('-sessions.csv')) throw new Error('Sessions export did not download a -sessions.csv file');
  done(`Settings shows members, gyms and share link; CSV exports downloaded ${file.suggestedFilename()} and ${sessionsFile.suggestedFilename()}`);

  await tab('Home').click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  await shot('1-home');
  await page.getByRole('link', { name: 'Group overview' }).click();
  await page.getByRole('heading', { name: 'Group overview' }).waitFor();
  await expectText('Ana 7');
  await shot('7-group-overview');
  done('Home and Group overview show the recomputed balances');

  // --- plan: the calendar of past climbing ----------------------------------------
  // Earlier days need passes bought before them: Ben buys at Summit Yard ten
  // days ago, then climbs there with Cho nine days ago, again on his own five
  // days ago, and Dev goes two days ago.
  await tab('Home').click();
  await page.getByRole('link', { name: 'Add purchase' }).click();
  await radio('Summit Yard').click();
  await radio('Ben').click();
  await page.getByLabel('Number of passes').fill('6');
  await page.getByLabel('Total paid (S$)').fill('90');
  await page.getByLabel('Bought on').fill(daysAgo(10));
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  for (const [left, climber, ago] of [[6, 'Ben', 9], [5, 'Cho', 9], [4, 'Ben', 5], [3, 'Dev', 2]]) {
    await page.getByRole('link', { name: 'Log a use' }).click();
    await radio('Summit Yard').click();
    await radio(`Ben · ${left} left`).click();
    await radio(climber).click();
    await page.getByLabel('Date').fill(daysAgo(ago));
    await page.getByRole('button', { name: 'Save use' }).click();
    await page.getByRole('heading', { name: 'My passes' }).waitFor();
  }

  await tab('Plan').click();
  await page.getByRole('heading', { name: 'Plan', exact: true }).waitFor();
  const tabNames = await page.getByRole('navigation', { name: 'Main' }).getByRole('link').allTextContents();
  if (tabNames.join('|') !== 'Home|Plan|History|Settle up|Settings') throw new Error(`Tabs are ${tabNames.join(', ')}`);
  const dayCell = (date) => page.locator(`.cal-day[data-date="${date}"]`);
  const todayCell = dayCell(daysAgo(0));
  const todayName = await todayCell.getAttribute('aria-label');
  if (!todayName.endsWith(', today, climbed at Boulder Hall, Granite Co and Chalk Room')) throw new Error(`Today is named "${todayName}"`);
  if ((await todayCell.getAttribute('aria-pressed')) !== 'true') throw new Error('Plan did not open with today selected');
  if ((await todayCell.locator('.cal-dot').count()) !== 3) throw new Error('Today does not show a dot for each of its three gyms');
  // Boulder Hall was climbed at West and with no outlet given, so it has two cards.
  if ((await page.locator('.day-card').count()) !== 4) throw new Error('Today does not show a card for each gym and outlet climbed');
  await page.locator('.day-card', { hasText: 'Boulder Hall' }).getByText('Ben · 2 passes used').waitFor();
  // Everyone is switched on to begin with, and there is nothing to switch back on.
  if ((await chipsOn()).join('|') !== 'Ana|Ben|Cho|Dev') throw new Error(`The People switched on are ${(await chipsOn()).join(', ')}`);
  if (await people.getByRole('button', { name: 'All', exact: true }).count()) throw new Error('"All" shows while everyone is on');
  // "Last climbed" is a grid: a row per gym and outlet (Boulder Hall at West
  // and with no outlet given are separate), a column per person, and a tick
  // for who climbed on the place's latest day. Ben and Cho were at Summit
  // Yard before, but only Dev on its latest day.
  sameGrid(
    await gridOf(),
    [
      ['Place', 'Ana', 'Ben', 'Cho', 'Dev'],
      ['Boulder Hall · West', 'today', 'not there', 'climbed', 'not there', 'not there'],
      ['Boulder Hall', 'today', 'climbed', 'not there', 'not there', 'not there'],
      ['Granite Co · Depot', 'today', 'climbed', 'not there', 'not there', 'not there'],
      ['Chalk Room', 'today', 'climbed', 'not there', 'not there', 'not there'],
      ['Summit Yard', '2 days ago', 'not there', 'not there', 'not there', 'climbed'],
    ],
    'With everyone on',
  );
  await page.getByRole('table', { name: 'Last climbed' }).waitFor();
  await page.locator('.visits tbody tr', { hasText: 'Summit Yard' }).locator(`td[title^="Ben: not there "]`).waitFor();
  await page.getByText('A tick marks who climbed on each place’s latest day.').waitFor();
  await noSidewaysScroll('Plan');
  // Scrolled under the bottom tab row, the grid's pinned Place column must
  // stay beneath it.
  const onTop = await page.evaluate(() => {
    const cell = document.querySelector('.visits thead .visits-place');
    const bar = document.querySelector('.tabs').getBoundingClientRect();
    window.scrollBy({ top: cell.getBoundingClientRect().top - bar.top, behavior: 'instant' });
    const box = cell.getBoundingClientRect();
    const y = bar.top + 10;
    if (box.bottom <= y || box.top >= y) return 'not under the tab row';
    const top = document.elementFromPoint(box.left + 20, y);
    window.scrollTo({ top: 0, behavior: 'instant' });
    return top.closest('.tabs') ? 'tabs' : 'grid';
  });
  if (onTop !== 'tabs') throw new Error(`With the grid scrolled under the tab row, the Place column is ${onTop === 'grid' ? 'drawn over it' : onTop}`);
  await shot('9-plan');
  done('Plan opens on this month with today selected: three gym dots, four cards, and a grid of five places by four people under "Last climbed"');

  // Nine days ago may be in the month before.
  if (!(await dayCell(daysAgo(9)).count())) await page.getByRole('button', { name: 'Previous month' }).click();
  await dayCell(daysAgo(9)).click();
  const both = page.locator('.day-card', { hasText: 'Summit Yard' });
  await both.getByText('Ben · 1 pass used').waitFor();
  await both.getByText('Cho · 1 pass used').waitFor();
  // Switch Ana and Dev off to compare Ben and Cho: only the places either has been to.
  await chip('Ana').click();
  await chip('Dev').click();
  if ((await chipsOn()).join('|') !== 'Ben|Cho') throw new Error(`After switching two off, the People on are ${(await chipsOn()).join(', ')}`);
  sameGrid(
    await gridOf(),
    [
      ['Place', 'Ben', 'Cho'],
      ['Boulder Hall · West', 'today', 'climbed', 'not there'],
      ['Summit Yard', '5 days ago', 'climbed', 'not there'],
    ],
    'Comparing Ben and Cho',
  );
  await both.getByText('Ben · 1 pass used').waitFor();
  await both.getByText('Cho · 1 pass used').waitFor();
  await shot('plan-two-people');
  // Then just Cho.
  await chip('Ben').click();
  await both.getByText('Cho · 1 pass used').waitFor();
  if (await both.getByText('Ben · 1 pass used').count()) throw new Error('The People chips still show Ben');
  sameGrid(await gridOf(), [['Place', 'Cho'], ['Summit Yard', '9 days ago', 'climbed']], 'With only Cho on');
  if (await dayCell(daysAgo(5)).locator('.cal-dot').count()) throw new Error('Ben’s day still has a dot with only Cho on');
  // Nobody: a prompt, an empty calendar and no grid.
  await chip('Cho').click();
  await page.getByText('Pick at least one person.').waitFor();
  if (await page.locator('.cal-dot:not(.cal-dot-key)').count()) throw new Error('The calendar still has dots with nobody selected');
  if (await page.locator('.visits').count()) throw new Error('The grid still shows with nobody selected');
  // "All" switches everyone back on.
  await people.getByRole('button', { name: 'All', exact: true }).click();
  if ((await chipsOn()).join('|') !== 'Ana|Ben|Cho|Dev') throw new Error('"All" did not switch everyone back on');
  if ((await gridOf()).length !== 6) throw new Error('"All" did not bring the whole grid back');
  await both.getByText('Ben · 1 pass used').waitFor();
  // A day with a single use opens that use for editing.
  if (!(await dayCell(daysAgo(2)).count())) await page.getByRole('button', { name: /^(Next month|Back to this month)$/ }).first().click();
  await dayCell(daysAgo(2)).click();
  await page.locator('.day-card', { hasText: 'Dev · 1 pass used' }).click();
  await page.getByRole('heading', { name: 'Edit use' }).waitFor();
  if ((await page.getByLabel('Date').inputValue()) !== daysAgo(2)) throw new Error('The card did not open its own use');
  done('Plan shows an earlier day with two climbers, narrows to the people switched on (two, one, nobody, then All), and opens a single use for editing');

  // A visit on a pass the group does not track (a day pass, a membership):
  // "Whose pass" is Outside the group. It records where Ana climbed, takes no
  // pass from anyone and makes nobody owe anything.
  await page.goto(link);
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  // Home lists the balances and what is owed; none of it may change.
  const homeBefore = await page.locator('main').innerText();
  await page.getByRole('link', { name: 'Log a use' }).click();
  await page.getByRole('heading', { name: 'Log a use' }).waitFor();
  await page.getByRole('radio', { name: 'Summit Yard', exact: true }).click();
  await page.getByRole('radio', { name: 'Outside the group pass' }).click();
  await expectText('No pass comes off anyone’s balance and nobody owes anything.');
  if (await page.getByRole('group', { name: 'Passes' }).count()) throw new Error('An outside pass still asks for a number of passes');
  if (await page.getByRole('radio', { name: 'Outside the group', exact: true }).count()) throw new Error('An outside pass still offers a climber outside the group');
  await noSidewaysScroll('Log a use with an outside pass');
  await shot('log-use-outside-pass');
  await page.getByRole('button', { name: 'Save use' }).click();
  await page.getByRole('heading', { name: 'My passes' }).waitFor();
  if ((await page.locator('main').innerText()) !== homeBefore) throw new Error('An outside-pass visit changed the balances or what is owed on Home');
  await tab('Plan').click();
  await page.locator('.day-card', { hasText: 'Summit Yard' }).getByText('Ana · outside pass').waitFor();
  const summit = (await gridOf()).find((row) => row[0] === 'Summit Yard');
  if (JSON.stringify(summit) !== JSON.stringify(['Summit Yard', 'today', 'climbed', 'not there', 'not there', 'not there'])) {
    throw new Error(`After the outside-pass visit, Summit Yard reads ${JSON.stringify(summit)}`);
  }
  await tab('History').click();
  await expectText('Ana on a pass from outside the group');
  done('Logged a visit on a pass from outside the group: no pass taken, nothing owed, and it shows on Plan, Last climbed and History');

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
