/**
 * End-to-end check of planned sessions at phone size, with made-up data.
 *
 *   BASE_URL=http://localhost:5173 SCREENS_DIR=e2e/screens npm run e2e:sessions
 *
 * Same requirements as walkthrough.mjs. The browser is put in Singapore
 * (`timezoneId`), so "for you" is Singapore time whatever this machine is set
 * to. It plans a timed session, a day-only one, a second session on the same
 * day and a one-time place in another time zone; answers as two other
 * members; logs a use from a session and checks it stays with that session;
 * cancels a session; and saves a screenshot of each new screen.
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
// COLOR_SCHEME=dark runs the same check with the device set to dark mode.
const colorScheme = process.env.COLOR_SCHEME === 'dark' ? 'dark' : 'light';
const VIEWPORT = { width: Number(process.env.VIEWPORT_WIDTH) || 390, height: 844 };
const context = await browser.newContext({
  viewport: VIEWPORT,
  deviceScaleFactor: 2,
  locale: 'en-SG',
  colorScheme,
  timezoneId: 'Asia/Singapore',
});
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
  // A form that scrolled to a lower field is shown from its top.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  await page.setViewportSize(VIEWPORT);
};
const expectText = async (text) => {
  await page.getByText(text, { exact: false }).first().waitFor();
};
const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)} but found ${JSON.stringify(actual)}`);
  }
};
/** Nothing is wider than the phone: no sideways scrolling, nothing clipped. */
const noOverflow = async (what) => {
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  if (scroll > client) throw new Error(`${what} is ${scroll}px wide on a ${client}px screen`);
};
const radio = (name) => page.getByRole('radio', { name, exact: true });
const mainTabs = () => page.getByRole('navigation', { name: 'Main' });
/** Goes to a tab. The session screen has no tab bar, so from there "Back" comes first. */
const openTab = async (name) => {
  if (!(await mainTabs().count())) await page.getByRole('link', { name: 'Back' }).click();
  await mainTabs().getByRole('link', { name, exact: true }).click();
};
const heading = (name) => page.getByRole('heading', { name, exact: true });
const region = (name) => page.getByRole('region', { name, exact: true });

// Dates come from the browser, which is in Singapore; this machine may not be.
let today = '';
/** The date `days` after today in Singapore (negative = before), as YYYY-MM-DD. */
const dayFrom = (days) => {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Saturday 5 December" */
const longDate = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
};
const dayCell = (date) => page.locator(`.cal-day[data-date="${date}"]`);
/** The People chips at the top of Plan. */
const people = page.getByRole('group', { name: 'People' });
const chip = (name) => people.getByRole('button', { name, exact: true });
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
/** Shows the month containing `date` on Plan and selects that day. */
async function showDay(date) {
  for (let i = 0; i < 3 && !(await dayCell(date).count()); i++) await page.getByRole('button', { name: 'Next month' }).click();
  await dayCell(date).click();
  await heading(longDate(date)).waitFor();
}
const viewAs = async (name) => {
  await openTab('Home');
  await page.getByRole('button', { name: /^Viewing as / }).click();
  await heading('Who are you?').waitFor();
  await page.getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: `Viewing as ${name}` }).waitFor();
};
const whoIsComing = () => region('Who is coming').getByRole('listitem').allTextContents();

/** Fills the New session form from Plan. `where` is a gym name or "Somewhere else". */
async function newSession({ date, where, outlet, place, zone, start, end, dayOnly, note, going = [] }) {
  await openTab('Plan');
  await page.getByRole('link', { name: 'New session' }).click();
  await heading('New session').waitFor();
  await page.getByRole('radiogroup', { name: 'Gym' }).getByRole('radio', { name: where, exact: true }).click();
  if (outlet) await page.getByRole('radiogroup', { name: 'Outlet' }).getByRole('radio', { name: outlet, exact: true }).click();
  if (place) await page.getByLabel('Place name').fill(place);
  if (zone) await page.getByLabel('Time zone').selectOption(zone);
  await page.getByLabel('Date').fill(date);
  if (dayOnly) await page.getByRole('button', { name: 'Just the day, time to be decided' }).click();
  if (start) await page.getByLabel('Starts').fill(start);
  if (end) await page.getByLabel('Ends (optional)').fill(end);
  if (note) await page.getByLabel('Note (optional)').fill(note);
  for (const name of going) await page.getByRole('group', { name: 'Who is going so far' }).getByRole('button', { name, exact: true }).click();
}
const saveSession = async () => {
  await page.getByRole('button', { name: 'Save session' }).click();
  await heading('Session').waitFor();
};

try {
  // --- a group, created on a phone in Singapore ------------------------------
  await page.goto(BASE_URL);
  today = await page.evaluate(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  await page.getByLabel('Group name').fill('Weekend Climbers');
  await page.getByRole('button', { name: 'Add another person' }).click();
  for (const [index, name] of ['Ana', 'Ben', 'Cho'].entries()) await page.getByLabel(`Person ${index + 1}`).fill(name);
  await page.getByRole('button', { name: 'Create group' }).click();
  await expectText('Weekend Climbers is ready');
  await page.getByRole('link', { name: 'Open the group' }).click();
  await heading('Who are you?').waitFor();
  await page.getByRole('button', { name: 'Ana', exact: true }).click();
  await page.getByRole('button', { name: 'Viewing as Ana' }).waitFor();

  await openTab('Settings');
  same(await page.getByLabel('Group time zone').inputValue(), 'Asia/Singapore', 'The new group’s time zone');
  done('Created a group on a phone in Singapore; its time zone is Asia/Singapore');

  // --- gyms: one at home, one abroad with its own time zone -----------------
  await page.getByRole('link', { name: 'Add a gym' }).click();
  await page.getByLabel('Gym name').fill('Boulder Hall');
  same(await page.getByLabel('Time zone').inputValue(), '', 'A new gym’s time zone');
  same(await page.getByLabel('Time zone').locator('option:checked').textContent(), 'Group time zone (Singapore)', 'A new gym’s time zone choice');
  for (const outlet of ['East', 'West']) {
    await page.getByLabel('New outlet name').fill(outlet);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Save gym' }).click();
  await heading('Settings').waitFor();

  await page.getByRole('link', { name: 'Add a gym' }).click();
  await page.getByLabel('Gym name').fill('Cliff Lab');
  await page.getByRole('radiogroup', { name: 'Colour' }).getByRole('radio', { name: 'Yellow', exact: true }).click();
  await page.getByRole('button', { name: 'Save gym' }).click();
  await heading('Settings').waitFor();

  await page.getByRole('link', { name: 'Add a gym' }).click();
  await page.getByLabel('Gym name').fill('Tokyo Wall');
  await page.getByLabel('Currency').selectOption('JPY');
  await page.getByLabel('Time zone').selectOption('Asia/Tokyo');
  await expectText('Times of sessions planned here are Tokyo time.');
  await noOverflow('The gym form');
  await shot('gym-form-time-zone');
  await page.getByRole('button', { name: 'Save gym' }).click();
  await heading('Settings').waitFor();
  await page.getByRole('link', { name: /Tokyo Wall/ }).click();
  await heading('Edit gym').waitFor();
  same(await page.getByLabel('Time zone').inputValue(), 'Asia/Tokyo', 'The saved gym time zone');
  await page.getByRole('link', { name: 'Cancel' }).click();
  // The gym form as the guide shows it: a gym on the group's zone, with a colour chosen.
  await page.getByRole('link', { name: /Cliff Lab/ }).click();
  await heading('Edit gym').waitFor();
  await shot('gym-form');
  await page.getByRole('link', { name: 'Cancel' }).click();
  await heading('Settings').waitFor();
  await noOverflow('Settings');
  await shot('settings');
  done('Added three gyms; Tokyo Wall has its own time zone, Asia/Tokyo, and Settings shows the group’s');

  // --- passes, and some climbing already in the past -------------------------
  await openTab('Home');
  await page.getByRole('link', { name: 'Add purchase' }).click();
  await radio('Boulder Hall').click();
  await radio('Ana').click();
  await page.getByLabel('Number of passes').fill('10');
  await page.getByLabel('Total paid (S$)').fill('174.50');
  await page.getByLabel('Bought on').fill(dayFrom(-12));
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await heading('My passes').waitFor();
  for (const [left, climber, ago] of [[10, 'Ana', 6], [9, 'Cho', 6], [8, 'Ana', 3]]) {
    await page.getByRole('link', { name: 'Log a use' }).click();
    await radio('Boulder Hall').click();
    await radio(`Ana · ${left} left`).click();
    await radio(climber).click();
    await page.getByLabel('Date').fill(dayFrom(-ago));
    await page.getByRole('button', { name: 'Save use' }).click();
    await heading('My passes').waitFor();
  }
  done('Ana bought 10 Boulder Hall passes; three uses are logged on earlier days');

  // --- a timed session at a gym ----------------------------------------------
  await newSession({ date: today, where: 'Boulder Hall', outlet: 'East', start: '14:00', end: '16:30', note: 'Top rope first, then dinner', going: ['Ben'] });
  same(await page.getByRole('group', { name: 'Who is going so far' }).locator('[aria-pressed="true"]').allTextContents(), ['Ana', 'Ben'], 'Going so far');
  const gymNote = page.locator('.time-note');
  await gymNote.getByText('2:00 pm to 4:30 pm').waitFor();
  same(await gymNote.locator('.stamp').textContent(), 'Singapore time', 'The zone stamp for a home gym');
  if ((await gymNote.textContent()).includes('for you')) throw new Error('A session in the device’s own zone shows a second time');
  await noOverflow('The new session form');
  await shot('new-session-gym');
  await saveSession();
  const afternoon = page.url();
  const where = region('Where and when');
  await where.getByText('Boulder Hall · East').waitFor();
  await where.getByText('2:00 pm to 4:30 pm').waitFor();
  await where.getByText('“Top rope first, then dinner”').waitFor();
  same(await where.locator('.stamp').textContent(), 'Planned', 'A new session’s stamp');
  same(await whoIsComing(), ['Ana (you)Going', 'BenGoing', 'Chono answer yet'], 'Who is coming');
  await expectText('Boulder Hall passes: Ana 7 left · Ben 0 left');
  done('Planned a timed session at Boulder Hall · East today, 2:00 pm to 4:30 pm, with Ana and Ben going');

  // --- a day-only session, and a second session on the first one's day -------
  await newSession({ date: dayFrom(2), where: 'Cliff Lab', dayOnly: true });
  if (await page.getByLabel('Starts').count()) throw new Error('"Just the day" still asks for a start time');
  await saveSession();
  const dayOnlyUrl = page.url();
  await region('Where and when').getByText('Time to be decided').waitFor();
  done('Planned a session with just the day: it reads "Time to be decided"');

  await newSession({ date: today, where: 'Boulder Hall', outlet: 'West', start: '19:30' });
  await saveSession();
  const evening = page.url();
  if (evening === afternoon) throw new Error('The second session replaced the first');
  await region('Where and when').getByText('7:30 pm').waitFor();
  done('Planned a second session at the same gym on the same day, at 7:30 pm');

  // --- times in other zones ----------------------------------------------------
  // A gym abroad: its own zone, and the viewer's time as well.
  await newSession({ date: dayFrom(5), where: 'Tokyo Wall', start: '19:00', end: '21:30' });
  same(await page.locator('.time-note .stamp').textContent(), 'Tokyo time', 'The zone stamp for the gym abroad');
  await expectText('Times are the gym’s local time. That is 6:00 pm to 8:30 pm for you in Singapore.');
  await saveSession();
  await region('Where and when').getByText('7:00 pm to 9:30 pm').waitFor();
  await region('Where and when').getByText('· Tokyo time').waitFor();
  await region('Where and when').getByText('That is 6:00 pm to 8:30 pm for you in Singapore.').waitFor();
  done('A session at Tokyo Wall shows "7:00 pm to 9:30 pm · Tokyo time. That is 6:00 pm to 8:30 pm for you in Singapore."');

  // A one-time place far enough away that the viewer's date is the next day.
  const tripDay = dayFrom(9);
  await newSession({ date: tripDay, where: 'Somewhere else', place: 'Brooklyn Bloc', zone: 'America/New_York', start: '19:00', end: '21:00' });
  same(await page.locator('.time-note .stamp').textContent(), 'New York time', 'The zone stamp for the one-time place');
  // New York is 12 or 13 hours behind Singapore, depending on its daylight saving.
  const rollover = new RegExp(`^That is (7|8):00 am to (9|10):00 am on ${longDate(dayFrom(10))} for you in Singapore\\.$`);
  const forYou = (await page.locator('.time-note .sub').textContent()).replace('Times are the place’s local time. ', '');
  if (!rollover.test(forYou)) throw new Error(`The one-time place’s time for the viewer reads "${forYou}"`);
  await noOverflow('The new session form for a one-time place');
  await shot('new-session-place');
  await saveSession();
  const trip = region('Where and when');
  await trip.getByText('Brooklyn Bloc').waitFor();
  await trip.getByText('· New York time').waitFor();
  await trip.getByText(forYou).waitFor();
  if (!(await trip.evaluate((el) => el.classList.contains('placec')))) throw new Error('The one-time place is not shown in grey');
  if (await heading('Log uses').count()) throw new Error('A one-time place offers to log uses');
  await expectText('A one-time place: there are no passes to log for it.');
  await shot('session-place');
  done(`A one-time place in New York shows the viewer’s time with the next day’s date: "${forYou}"`);

  await openTab('Settings');
  await heading('Settings').waitFor();
  if (await page.getByRole('link', { name: /Brooklyn Bloc/ }).count()) throw new Error('The one-time place was added to the gyms');
  done('The one-time place was not added to the gyms in Settings');

  // --- the month ---------------------------------------------------------------
  await openTab('Plan');
  await heading('Plan').waitFor();
  const todayCell = dayCell(today);
  same(await todayCell.getAttribute('aria-label'), `${longDate(today)}, today, planned at Boulder Hall`, 'Today’s name');
  same(await todayCell.locator('.cal-ring').count(), 2, 'Rings under today, one per session');
  same(await todayCell.locator('.cal-dot').count(), 0, 'Dots under today before anything is logged');
  same(await page.locator('.session-card').count(), 2, 'Session cards for today');
  same(await page.locator('.session-card .row-title').allTextContents(), ['Boulder Hall · East Planned', 'Boulder Hall · West Planned'], 'Today’s cards, in time order');
  const next = await region('Next up').getByRole('link').allTextContents();
  same(next.length, 3, 'Upcoming sessions after today under "Next up"');
  if (!next[0].startsWith('Cliff Lab') || !next[0].includes('time to be decided')) throw new Error(`The day-only session reads "${next[0]}"`);
  if (!next[1].includes('7:00 pm to 9:30 pm Tokyo time')) throw new Error(`The Tokyo session reads "${next[1]}"`);
  // Everyone is on: "Last climbed" ticks who climbed on each place's latest day
  // (Cho was at Boulder Hall too, but three days before Ana).
  same(await people.locator('button[aria-pressed="true"]').allTextContents(), ['Ana', 'Ben', 'Cho'], 'The People switched on');
  same(
    await gridOf(),
    [
      ['Place', 'Ana', 'Ben', 'Cho'],
      ['Boulder Hall', '3 days ago', 'climbed', 'not there', 'not there'],
    ],
    '"Last climbed" before the sessions',
  );
  await noOverflow('Plan');
  await shot('plan-month');
  done('Plan rings today twice (two sessions), lists both cards in time order, and "Next up" lists the three later sessions without repeating today');

  await showDay(tripDay);
  const tripCell = dayCell(tripDay);
  same(await tripCell.getAttribute('aria-label'), `${longDate(tripDay)}, planned at Brooklyn Bloc`, 'The trip day’s name');
  if (!(await tripCell.locator('.cal-ring').first().evaluate((el) => el.classList.contains('placec')))) throw new Error('The one-time place’s ring is not grey');
  await page.locator('.session-card', { hasText: 'Brooklyn Bloc' }).getByText(forYou).waitFor();
  done('The one-time place has a grey ring, and its card gives the viewer’s time and date too');

  // --- answering, as two other members ------------------------------------------
  const answerButton = (name) => page.getByRole('group', { name: 'Your answer' }).getByRole('button', { name, exact: true });
  await viewAs('Ben');
  await page.goto(evening);
  await heading('Session').waitFor();
  same(await whoIsComing(), ['AnaGoing', 'Ben (you)no answer yet', 'Chono answer yet'], 'The evening session before Ben answers');
  await answerButton('Interested').click();
  await region('Who is coming').getByText('Interested', { exact: true }).waitFor();
  same(await whoIsComing(), ['AnaGoing', 'Ben (you)Interested', 'Chono answer yet'], 'After Ben answers Interested');
  same(await answerButton('Interested').getAttribute('aria-pressed'), 'true', 'Ben’s Interested button');

  await viewAs('Cho');
  await page.goto(evening);
  await heading('Session').waitFor();
  await answerButton('Can’t go').click();
  await region('Who is coming').getByText('can’t go').waitFor();
  same(await whoIsComing(), ['AnaGoing', 'BenInterested', 'Cho (you)can’t go'], 'After Cho answers Can’t go');
  // Tapping the same answer again takes it back.
  await answerButton('Can’t go').click();
  await region('Who is coming').getByText('can’t go').waitFor({ state: 'detached' });
  same(await whoIsComing(), ['AnaGoing', 'BenInterested', 'Cho (you)no answer yet'], 'After Cho takes the answer back');
  await page.goto(afternoon);
  await heading('Session').waitFor();
  await answerButton('Going').click();
  await region('Who is coming').locator('li', { hasText: 'Cho' }).getByText('Going', { exact: true }).waitFor();
  same(await whoIsComing(), ['AnaGoing', 'BenGoing', 'Cho (you)Going'], 'The afternoon session after Cho answers Going');
  await shot('session');
  done('Ben answered Interested and Cho answered Can’t go, took it back, then Going: each acted only for themselves');

  // --- logging a use from a session ----------------------------------------------
  await viewAs('Ana');
  await page.goto(afternoon);
  await heading('Session').waitFor();
  same(await region('Log uses').getByRole('listitem').allTextContents(), ['AnaLog use', 'BenLog use', 'ChoLog use'], 'Log uses, before');
  await region('Log uses').getByRole('link', { name: 'Log use for Ben' }).click();
  await heading('Log a use').waitFor();
  for (const [name, what] of [['Boulder Hall', 'gym'], ['East', 'outlet'], ['Ben', 'climber'], ['Ana · 7 left', 'owner']]) {
    if ((await radio(name).getAttribute('aria-checked')) !== 'true') throw new Error(`Log a use did not open with the ${what} "${name}" chosen`);
  }
  same(await page.getByLabel('Date').inputValue(), today, 'The date on Log a use');
  await expectText('Part of the session planned at Boulder Hall · East');
  await expectText('Ben will owe Ana S$17.45 for this pass.');
  await shot('log-use-from-session');
  await page.getByRole('button', { name: 'Save use' }).click();
  await heading('Session').waitFor();
  if (page.url() !== afternoon) throw new Error('Saving the use did not return to its session');
  same(await region('Log uses').getByRole('listitem').allTextContents(), ['AnaLog use', 'Ben1 pass logged', 'ChoLog use'], 'Log uses, after');
  same(await region('Where and when').locator('.stamp').textContent(), 'Climbed', 'The session’s stamp once a use is logged');
  await shot('session-logged');
  // The use knows its session.
  await region('Log uses').getByRole('link', { name: '1 pass logged' }).click();
  await heading('Edit use').waitFor();
  await expectText('Part of the session planned at Boulder Hall · East');
  await page.getByRole('link', { name: 'Cancel' }).click();
  await heading('History').waitFor();
  done('"Log use" for Ben opened Log a use filled in, saved, returned to the session, and the use is linked to it');

  await openTab('Plan');
  await heading('Plan').waitFor();
  same(await dayCell(today).getAttribute('aria-label'), `${longDate(today)}, today, climbed at Boulder Hall, planned at Boulder Hall`, 'Today’s name after logging');
  same([await dayCell(today).locator('.cal-dot').count(), await dayCell(today).locator('.cal-ring').count()], [1, 1], 'Today’s dot and ring');
  same(await page.locator('.day-card').count(), 2, 'Cards for today: the use is under its session, not on its own');
  const cards = page.locator('.session-card');
  same(await cards.locator('.stamp').allTextContents(), ['Climbed', 'Planned'], 'The two sessions’ stamps');
  await cards.nth(0).getByText('Ben · 1 pass used').waitFor();
  if ((await cards.nth(1).textContent()).includes('pass used')) throw new Error('The use also shows under the evening session');
  // The use adds a row for the outlet, with a visit for Ben alone.
  same(
    await gridOf(),
    [
      ['Place', 'Ana', 'Ben', 'Cho'],
      ['Boulder Hall · East', 'today', 'not there', 'climbed', 'not there'],
      ['Boulder Hall', '3 days ago', 'climbed', 'not there', 'not there'],
    ],
    '"Last climbed" after logging',
  );
  await noOverflow('Plan after logging');
  await shot('plan-after-log');
  done('On Plan the use shows under the afternoon session only; the evening session at the same gym is still planned');

  // --- the People chips and sessions -------------------------------------------------
  // With only Cho on: the afternoon session Cho is going to stays, still
  // Climbed but without Ben's use; the evening one, which Cho has not
  // answered, does not.
  await chip('Ana').click();
  await chip('Ben').click();
  same(await people.locator('button[aria-pressed="true"]').allTextContents(), ['Cho'], 'The People switched on');
  same([await dayCell(today).locator('.cal-dot').count(), await dayCell(today).locator('.cal-ring').count()], [1, 0], 'Today’s dot and ring with only Cho on');
  same(await page.locator('.session-card .row-title').allTextContents(), ['Boulder Hall · East Climbed'], 'Today’s cards with only Cho on');
  if ((await page.locator('.session-card').first().textContent()).includes('pass used')) throw new Error('Ben’s use shows with only Cho on');
  same(await gridOf(), [['Place', 'Cho'], ['Boulder Hall', '6 days ago', 'climbed']], '"Last climbed" with only Cho on');
  // Ana and Ben together: both sessions (Ana is going to the evening one), and their own climbing.
  await chip('Cho').click();
  await chip('Ana').click();
  await chip('Ben').click();
  same(await page.locator('.session-card .row-title').allTextContents(), ['Boulder Hall · East Climbed', 'Boulder Hall · West Planned'], 'Today’s cards with Ana and Ben on');
  await page.locator('.session-card').first().getByText('Ben · 1 pass used').waitFor();
  same(
    await gridOf(),
    [
      ['Place', 'Ana', 'Ben'],
      ['Boulder Hall · East', 'today', 'not there', 'climbed'],
      ['Boulder Hall', '3 days ago', 'climbed', 'not there'],
    ],
    '"Last climbed" with Ana and Ben on',
  );
  await people.getByRole('button', { name: 'All', exact: true }).click();
  same((await gridOf()).length, 3, 'Rows of "Last climbed" after "All"');
  same(await page.locator('.session-card .stamp').allTextContents(), ['Climbed', 'Planned'], 'The two sessions’ stamps after "All"');
  done('The People chips narrow sessions, cards and the "Last climbed" grid to the people switched on, and "All" brings everyone back');

  // --- cancelling a session ---------------------------------------------------------
  await page.goto(dayOnlyUrl);
  await heading('Session').waitFor();
  await page.getByRole('button', { name: 'Cancel session' }).click();
  await page.getByRole('alertdialog', { name: 'Cancel this session?' }).getByRole('button', { name: 'Cancel session' }).click();
  await heading('Plan').waitFor();
  same(await region('Next up').getByRole('link').count(), 2, 'Sessions after today under "Next up" after one is cancelled');
  await showDay(dayFrom(2));
  same(await dayCell(dayFrom(2)).locator('.cal-ring').count(), 0, 'Rings on the cancelled session’s day');
  await page.goto(dayOnlyUrl);
  await heading('Session not found').waitFor();
  done('Cancelled the day-only session: its ring is gone and its link says the session no longer exists');

  if (problems.length > 0) throw new Error(`Browser reported problems:\n${problems.join('\n')}`);
  console.log(`\nSESSIONS CHECK PASSED (${step} steps). Screenshots in ${OUT}`);
} catch (error) {
  await page.screenshot({ path: join(OUT, 'failure.png'), fullPage: true }).catch(() => {});
  console.error(`\nSESSIONS CHECK FAILED after step ${step}: ${error.message}`);
  if (problems.length > 0) console.error(problems.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
