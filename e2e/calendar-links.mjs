/**
 * End-to-end check of calendar links at phone size, with made-up data.
 *
 *   BASE_URL=http://localhost:5173 SCREENS_DIR=e2e/screens npm run e2e:calendar
 *
 * Same requirements as walkthrough.mjs. The browser is put in Singapore. It
 * plans sessions, then on the session screen: opens "Add to my calendar",
 * checks the Google Calendar link, downloads the .ics file and reads it;
 * shares to chat through the clipboard (a device that cannot share) and
 * through the share sheet (a made-up one). In Settings it checks the
 * calendar feed section: the subscribe links, Copy link and Reset link.
 * It saves a screenshot of the session screen and of the feed section.
 *
 * This checks the links only. Whether a feed address answers is checked by
 * `npm run e2e:feed`, which needs the Worker and a database.
 * It exits non-zero on the first thing that is not as expected.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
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
  acceptDownloads: true,
  permissions: ['clipboard-read', 'clipboard-write'],
});
// A device with no share sheet, like a desktop browser, unless a step gives it one.
await context.addInitScript(() => {
  Object.defineProperty(navigator, 'share', { value: undefined, configurable: true, writable: true });
});
const page = await context.newPage();
page.setDefaultTimeout(10_000);
const problems = [];
page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
});
const dialogs = [];
page.on('dialog', (dialog) => {
  dialogs.push(dialog.message());
  return dialog.accept();
});

let step = 0;
const done = (text) => console.log(`  ${String(++step).padStart(2)}. ${text}`);
const fullHeight = async () => {
  await page.evaluate(() => document.fonts.ready);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: VIEWPORT.width, height: Math.max(VIEWPORT.height, height) });
  await page.evaluate(() => window.scrollTo(0, 0));
};
/** Screenshot at phone width; the viewport grows so a long screen is captured whole. */
const shot = async (name) => {
  await fullHeight();
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  await page.setViewportSize(VIEWPORT);
};
/** Screenshot of one part of a screen, with a little of the page around it. */
const shotOf = async (locator, name) => {
  await fullHeight();
  const box = await locator.boundingBox();
  const pad = 16;
  await page.screenshot({
    path: join(OUT, `${name}.png`),
    clip: { x: 0, y: Math.max(0, box.y - pad), width: VIEWPORT.width, height: box.height + pad * 2 },
  });
  await page.setViewportSize(VIEWPORT);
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
const mainTabs = () => page.getByRole('navigation', { name: 'Main' });
const openTab = async (name) => {
  if (!(await mainTabs().count())) await page.getByRole('link', { name: 'Back' }).click();
  await mainTabs().getByRole('link', { name, exact: true }).click();
};
const heading = (name) => page.getByRole('heading', { name, exact: true });
const viewAs = async (name) => {
  await openTab('Home');
  await page.getByRole('button', { name: /^Viewing as / }).click();
  await heading('Who are you?').waitFor();
  await page.getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: `Viewing as ${name}` }).waitFor();
};

let today = '';
const dayFrom = (days) => {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const stamp = (date) => date.replace(/-/g, '');
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Saturday 5 December 2026" */
const longDateYear = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
};

async function newSession({ date, where, outlet, start, end, dayOnly, note, going = [] }) {
  await openTab('Plan');
  await page.getByRole('link', { name: 'New session' }).click();
  await heading('New session').waitFor();
  await page.getByRole('radiogroup', { name: 'Gym' }).getByRole('radio', { name: where, exact: true }).click();
  if (outlet) await page.getByRole('radiogroup', { name: 'Outlet' }).getByRole('radio', { name: outlet, exact: true }).click();
  await page.getByLabel('Date').fill(date);
  if (dayOnly) await page.getByRole('button', { name: 'Just the day, time to be decided' }).click();
  if (start) await page.getByLabel('Starts').fill(start);
  if (end) await page.getByLabel('Ends (optional)').fill(end);
  if (note) await page.getByLabel('Note (optional)').fill(note);
  for (const name of going) await page.getByRole('group', { name: 'Who is going so far' }).getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: 'Save session' }).click();
  await heading('Session').waitFor();
  return page.url();
}
const addToCalendar = () => page.getByRole('button', { name: 'Add to my calendar' });
/** Opens the chooser and returns the Google Calendar link's parameters. */
async function googleParams() {
  if ((await addToCalendar().getAttribute('aria-expanded')) !== 'true') await addToCalendar().click();
  const href = await page.getByRole('group', { name: 'Add to my calendar' }).getByRole('link', { name: 'Google Calendar' }).getAttribute('href');
  const url = new URL(href);
  same(`${url.origin}${url.pathname}`, 'https://calendar.google.com/calendar/render', 'The Google Calendar link');
  return Object.fromEntries(url.searchParams);
}
const feed = () => page.getByRole('group', { name: 'Calendar feed' });
const feedLink = () => feed().getByLabel('Calendar feed link').inputValue();

try {
  // --- a group, two gyms, three sessions --------------------------------------
  await page.goto(BASE_URL);
  today = await page.evaluate(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  await page.getByLabel('Group name').fill('Weekend Climbers');
  await page.getByRole('button', { name: 'Add another person' }).click();
  for (const [index, name] of ['Ana', 'Ben', 'Cho'].entries()) await page.getByLabel(`Person ${index + 1}`).fill(name);
  await page.getByRole('button', { name: 'Create group' }).click();
  await page.getByRole('link', { name: 'Open the group' }).click();
  await heading('Who are you?').waitFor();
  await page.getByRole('button', { name: 'Ana', exact: true }).click();
  await page.getByRole('button', { name: 'Viewing as Ana' }).waitFor();
  const token = /\/g\/([^/]+)/.exec(page.url())[1];

  await openTab('Settings');
  await page.getByRole('link', { name: 'Add a gym' }).click();
  await page.getByLabel('Gym name').fill('Boulder Hall');
  await page.getByLabel('New outlet name').fill('East');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Save gym' }).click();
  await heading('Settings').waitFor();
  await page.getByRole('link', { name: 'Add a gym' }).click();
  await page.getByLabel('Gym name').fill('Tokyo Wall');
  await page.getByLabel('Time zone').selectOption('Asia/Tokyo');
  await page.getByRole('button', { name: 'Save gym' }).click();
  await heading('Settings').waitFor();

  const day = dayFrom(3);
  const evening = await newSession({ date: day, where: 'Boulder Hall', outlet: 'East', start: '19:00', end: '21:30', note: 'Dinner after', going: ['Ben'] });
  const sessionId = evening.split('/').pop();
  const dayOnly = await newSession({ date: dayFrom(5), where: 'Boulder Hall', dayOnly: true });
  // 07:30 in Tokyo is 22:30 the evening before in UTC; no end, so two hours.
  const abroad = await newSession({ date: dayFrom(8), where: 'Tokyo Wall', start: '07:30' });
  done('Created a group, two gyms (one in Tokyo time) and three sessions: timed, day-only, and one in Tokyo with no end time');

  // --- add to my calendar: the chooser and the Google link ---------------------
  await page.goto(evening);
  await heading('Session').waitFor();
  same(await addToCalendar().getAttribute('aria-expanded'), 'false', 'The chooser before it is opened');
  same(
    await googleParams(),
    {
      action: 'TEMPLATE',
      text: 'Boulder Hall · East',
      // 7:00 pm to 9:30 pm in Singapore is 11:00 to 13:30 UTC, the same day.
      dates: `${stamp(day)}T110000Z/${stamp(day)}T133000Z`,
      details: 'Dinner after\nGoing: Ana, Ben',
      location: 'Boulder Hall, East',
    },
    'The Google Calendar link for a timed session',
  );
  await page.getByText('Share to chat sends a link to this session. Anyone with the link can open and change the whole group.').waitFor();
  await noOverflow('The session screen with the chooser open');
  await shot('session-calendar');
  done('"Add to my calendar" opens a chooser; the Google Calendar link carries the title, the times in UTC, the details and the place');

  // --- add to my calendar: the .ics file -----------------------------------------
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Apple Calendar or other (.ics file)' }).click();
  const download = await downloading;
  same(download.suggestedFilename(), `boulder-hall-east-${day}.ics`, 'The file’s name');
  const ics = readFileSync(await download.path(), 'utf8');
  const lines = ics.split('\r\n');
  const dtstamp = lines.find((line) => line.startsWith('DTSTAMP:'));
  if (!/^DTSTAMP:\d{8}T\d{6}Z$/.test(dtstamp ?? '')) throw new Error(`The file’s DTSTAMP reads "${dtstamp}"`);
  same(
    lines,
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//pass-tracker//Planned sessions//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:session-${sessionId}@pass-tracker`,
      dtstamp,
      `DTSTART:${stamp(day)}T110000Z`,
      `DTEND:${stamp(day)}T133000Z`,
      'SUMMARY:Boulder Hall · East',
      'LOCATION:Boulder Hall\\, East',
      'DESCRIPTION:Dinner after\\nGoing: Ana\\, Ben',
      'TRANSP:OPAQUE',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ],
    'The downloaded .ics file',
  );
  done(`Downloaded ${download.suggestedFilename()}: one event, ${stamp(day)}T110000Z to ${stamp(day)}T133000Z, made in the browser`);

  // --- a day-only session and one in another zone --------------------------------
  await page.goto(dayOnly);
  await heading('Session').waitFor();
  const allDay = await googleParams();
  same([allDay.dates, allDay.text, allDay.details], [`${stamp(dayFrom(5))}/${stamp(dayFrom(6))}`, 'Boulder Hall', 'Time to be decided.\nGoing: Ana'], 'The link for a day-only session');
  await page.goto(abroad);
  await heading('Session').waitFor();
  same((await googleParams()).dates, `${stamp(dayFrom(7))}T223000Z/${stamp(dayFrom(8))}T003000Z`, 'The link for 7:30 am in Tokyo with no end time');
  done('A day-only session is an all-day event; 7:30 am in Tokyo is 22:30 UTC the day before, for two hours');

  // --- an Interested viewer ---------------------------------------------------------
  await viewAs('Cho');
  await page.goto(evening);
  await heading('Session').waitFor();
  await page.getByRole('group', { name: 'Your answer' }).getByRole('button', { name: 'Interested', exact: true }).click();
  await page.getByRole('region', { name: 'Who is coming' }).getByText('Interested', { exact: true }).waitFor();
  const forCho = await googleParams();
  same([forCho.text, forCho.details], ['Boulder Hall · East (interested)', 'Dinner after\nGoing: Ana, Ben\nInterested: Cho'], 'The link for someone who is Interested');
  done('For Cho, who is Interested, the event is titled "Boulder Hall · East (interested)"');

  // --- share to chat ------------------------------------------------------------------
  const text = `Climbing: Boulder Hall · East\n${longDateYear(day)}, 7:00 pm to 9:30 pm (Singapore time)\nGoing: Ana, Ben\nInterested: Cho\n“Dinner after”`;
  const link = `${BASE_URL}/g/${token}/plan/session/${sessionId}`;
  await page.getByRole('button', { name: 'Share to chat' }).click();
  await page.getByText('Details and link copied. Paste them into your chat.').waitFor();
  same(await page.evaluate(() => navigator.clipboard.readText()), `${text}\n${link}`, 'The clipboard after Share to chat');
  await noOverflow('The session screen after sharing');
  await shot('session-shared');
  done('With no share sheet, "Share to chat" copied the details and the session’s link, and said so');

  // A device that can share gets its share sheet, with the link as the url.
  await page.evaluate(() => {
    navigator.share = (data) => {
      window.sharedWith = data;
      return Promise.resolve();
    };
  });
  await page.evaluate(() => navigator.clipboard.writeText('untouched'));
  await page.getByRole('button', { name: 'Share to chat' }).click();
  await page.waitForFunction(() => window.sharedWith);
  same(await page.evaluate(() => window.sharedWith), { title: 'Climbing: Boulder Hall · East', text, url: link }, 'What the share sheet was given');
  same(await page.evaluate(() => navigator.clipboard.readText()), 'untouched', 'The clipboard when the device can share');
  // The link opens the session in the app.
  await page.goto(link);
  await heading('Session').waitFor();
  await page.getByRole('region', { name: 'Where and when' }).getByText('Boulder Hall · East').waitFor();
  done('With a share sheet, it was given the title, the text and the link; the link opens the session');

  // --- the calendar feed in Settings -----------------------------------------------------
  await viewAs('Ana');
  await openTab('Plan');
  await page.getByRole('link', { name: 'See your sessions in your own calendar app' }).click();
  await heading('Settings').waitFor();
  const first = await feedLink();
  const key = /^\/feed\/([0-9a-f]{64})\.ics$/.exec(new URL(first).pathname)?.[1];
  if (!key || new URL(first).origin !== BASE_URL) throw new Error(`The feed link reads "${first}"`);
  if (first.includes(token)) throw new Error('The feed link contains the group link');
  const webcal = first.replace(/^https?:/, 'webcal:');
  same(await feed().getByRole('link', { name: 'Subscribe in Apple Calendar or Outlook' }).getAttribute('href'), webcal, 'The Apple Calendar link');
  same(
    await feed().getByRole('link', { name: 'Subscribe in Google Calendar' }).getAttribute('href'),
    `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`,
    'The Google Calendar subscribe link',
  );
  await feed().getByText('Ana is marked Going or Interested for', { exact: false }).waitFor();
  await feed().getByText('Sync timing & privacy').click();
  for (const words of ['It is one-way', 'Google Calendar can take several hours', 'It cannot open or change the group']) {
    await feed().getByText(words, { exact: false }).waitFor();
  }
  if (!(await feed().evaluate((el) => el.getBoundingClientRect().top < window.innerHeight))) throw new Error('The Plan link did not bring the feed section into view');
  await noOverflow('Settings');
  await shotOf(feed(), 'calendar-feed');
  await shot('settings-feed');
  done('Plan links to the Calendar feed in Settings: a webcal link, Google’s add-by-URL link, and what the feed holds');

  await feed().getByRole('button', { name: 'Copy link' }).click();
  await feed().getByText('Calendar link copied.').waitFor();
  same(await page.evaluate(() => navigator.clipboard.readText()), first, 'The clipboard after Copy link');
  await feed().getByRole('button', { name: 'Reset link' }).click();
  const resetDialog = page.getByRole('alertdialog', { name: 'Reset your calendar link?' });
  await resetDialog.waitFor();
  await resetDialog.getByRole('button', { name: 'Reset link' }).click();
  await feed().getByText('New link made. The old one no longer works: subscribe again with this one.').waitFor();
  const second = await feedLink();
  if (second === first || !/\/feed\/[0-9a-f]{64}\.ics$/.test(second)) throw new Error(`After a reset the feed link reads "${second}"`);
  await page.reload();
  await heading('Settings').waitFor();
  same(await feedLink(), second, 'The feed link after a reload');
  done('Copy link copied the feed address; Reset link asked first, then gave a new address that stays after a reload');

  await viewAs('Ben');
  await openTab('Settings');
  const bens = await feedLink();
  if (bens === second || bens === first) throw new Error('Ben was shown Ana’s feed link');
  done('Ben, on the same device, has a feed link of his own');

  if (problems.length > 0) throw new Error(`Browser reported problems:\n${problems.join('\n')}`);
  console.log(`\nCALENDAR LINKS CHECK PASSED (${step} steps). Screenshots in ${OUT}`);
} catch (error) {
  await page.screenshot({ path: join(OUT, 'calendar-failure.png'), fullPage: true }).catch(() => {});
  console.error(`\nCALENDAR LINKS CHECK FAILED after step ${step}: ${error.message}`);
  if (problems.length > 0) console.error(problems.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
