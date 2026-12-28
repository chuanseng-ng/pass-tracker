// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Session } from '../core/ledger';
import type { SessionInput } from '../data/api';
import { makeGroup, type TestGroup } from '../test/harness';

/**
 * Calendar links on the screens: adding one session to a calendar, sharing it
 * to a chat, and the personal calendar feed in Settings. A made-up group seen
 * on Thursday 3 December 2026 from a phone in Singapore.
 */
vi.mock('../lib/timezones', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/timezones')>()),
  deviceTimeZone: () => 'Asia/Singapore',
}));

let group: TestGroup;
let clipboard: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

function plan(over: Partial<SessionInput> & { going?: string[] } = {}): Promise<Session> {
  const { going, ...rest } = over;
  return group.api.saveSession(group.token, {
    gym_id: group.ids['Boulder Hall'],
    outlet_id: group.ids['East'],
    place_name: null,
    time_zone: null,
    session_date: '2026-12-12',
    start_time: '19:00',
    end_time: '21:30',
    note: 'Dinner after',
    created_by: group.ids['Ana'],
    going: (going ?? ['Ana', 'Ben']).map((name) => group.ids[name]),
    ...rest,
  });
}

const openSession = async (session: Session, viewer?: string) => {
  group.open(`/plan/session/${session.id}`, viewer);
  await screen.findByRole('heading', { name: 'Session' });
};

function setShare(share: ((data: ShareData) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, 'share', { value: share, configurable: true, writable: true });
}

const readBlob = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(Date.UTC(2026, 11, 3, 2, 0, 0)) });
  window.localStorage.clear();
  group = await makeGroup();
  clipboard = vi.fn(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: clipboard }, configurable: true });
  setShare(undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('Add to my calendar', () => {
  it('opens a chooser with a file for Apple Calendar and a link for Google Calendar', async () => {
    const session = await plan();
    await openSession(session);
    const add = screen.getByRole('button', { name: 'Add to my calendar' });
    expect(screen.queryByRole('group', { name: 'Add to my calendar' })).not.toBeInTheDocument();

    await userEvent.click(add);
    expect(add).toHaveAttribute('aria-expanded', 'true');
    const chooser = within(screen.getByRole('group', { name: 'Add to my calendar' }));
    expect(chooser.getByRole('button', { name: 'Apple Calendar or other (.ics file)' })).toBeInTheDocument();
    const google = chooser.getByRole('link', { name: 'Google Calendar' });
    expect(google).toHaveAttribute('target', '_blank');
    expect(google).toHaveAttribute('rel', 'noopener noreferrer');
    const url = new URL(google.getAttribute('href')!);
    expect(`${url.origin}${url.pathname}`).toBe('https://calendar.google.com/calendar/render');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: 'TEMPLATE',
      text: 'Boulder Hall · East',
      dates: '20261212T110000Z/20261212T133000Z',
      details: 'Dinner after\nGoing: Ana, Ben',
      location: 'Boulder Hall, East',
    });
    expect(chooser.getByRole('link', { name: 'calendar feed' })).toHaveAttribute('href', `/g/${group.token}/settings#calendar-feed`);

    await userEvent.click(add);
    expect(screen.queryByRole('group', { name: 'Add to my calendar' })).not.toBeInTheDocument();
  });

  it('downloads a one-event .ics made in the browser', async () => {
    const session = await plan();
    let saved: Blob | null = null;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      saved = blob;
      return 'blob:made-up';
    });
    URL.revokeObjectURL = vi.fn();
    let fileName = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      fileName = this.download;
    });
    await openSession(session);
    await userEvent.click(screen.getByRole('button', { name: 'Add to my calendar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Apple Calendar or other (.ics file)' }));

    expect(click).toHaveBeenCalledTimes(1);
    expect(fileName).toBe('boulder-hall-east-2026-12-12.ics');
    expect(saved!.type).toBe('text/calendar;charset=utf-8');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:made-up');
    expect(await readBlob(saved!)).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//pass-tracker//Planned sessions//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        `UID:session-${session.id}@pass-tracker`,
        'DTSTAMP:20261203T020000Z',
        'DTSTART:20261212T110000Z',
        'DTEND:20261212T133000Z',
        'SUMMARY:Boulder Hall · East',
        'LOCATION:Boulder Hall\\, East',
        'DESCRIPTION:Dinner after\\nGoing: Ana\\, Ben',
        'TRANSP:OPAQUE',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });

  it('marks the event (interested) for a viewer who is only Interested, and uses the place’s zone', async () => {
    const session = await plan({
      gym_id: null,
      outlet_id: null,
      place_name: 'Tokyo Wall',
      time_zone: 'Asia/Tokyo',
      session_date: '2026-12-20',
      start_time: '07:30',
      end_time: null,
      note: null,
      going: ['Ana'],
    });
    await group.api.setAttendance(group.token, session.id, group.ids['Cho'], 'interested');
    await openSession(session, 'Cho');
    await userEvent.click(screen.getByRole('button', { name: 'Add to my calendar' }));
    const url = new URL(screen.getByRole('link', { name: 'Google Calendar' }).getAttribute('href')!);
    expect(url.searchParams.get('text')).toBe('Tokyo Wall (interested)');
    expect(url.searchParams.get('dates')).toBe('20261219T223000Z/20261220T003000Z');
    expect(url.searchParams.get('details')).toBe('Going: Ana\nInterested: Cho');
    expect(url.searchParams.get('location')).toBe('Tokyo Wall');
  });

  it('makes a day-only session an all-day event', async () => {
    const session = await plan({ start_time: null, end_time: null });
    await openSession(session);
    await userEvent.click(screen.getByRole('button', { name: 'Add to my calendar' }));
    const url = new URL(screen.getByRole('link', { name: 'Google Calendar' }).getAttribute('href')!);
    expect(url.searchParams.get('dates')).toBe('20261212/20261213');
  });
});

describe('Share to chat', () => {
  const expectedText = 'Climbing: Boulder Hall · East\nSaturday 12 December 2026, 7:00 pm to 9:30 pm (Singapore time)\nGoing: Ana, Ben\n“Dinner after”';

  it('reminds that the link gives access to the group', async () => {
    await openSession(await plan());
    expect(screen.getByText('Share to chat sends a link to this session. Anyone with the link can open and change the whole group.')).toBeInTheDocument();
  });

  it('uses the device’s share sheet when it has one: title, text and the session’s link', async () => {
    const session = await plan();
    const share = vi.fn(async () => undefined);
    setShare(share);
    await openSession(session);
    await userEvent.click(screen.getByRole('button', { name: 'Share to chat' }));

    expect(share).toHaveBeenCalledWith({
      title: 'Climbing: Boulder Hall · East',
      text: expectedText,
      url: `${window.location.origin}/g/${group.token}/plan/session/${session.id}`,
    });
    expect(clipboard).not.toHaveBeenCalled();
    expect(screen.queryByText(/copied/i)).not.toBeInTheDocument();
  });

  it('copies the text and the link when the device cannot share, and says so', async () => {
    const session = await plan();
    await openSession(session);
    await userEvent.click(screen.getByRole('button', { name: 'Share to chat' }));

    await screen.findByText('Details and link copied. Paste them into your chat.');
    expect(clipboard).toHaveBeenCalledWith(`${expectedText}\n${window.location.origin}/g/${group.token}/plan/session/${session.id}`);
  });

  it('does nothing more when the share sheet is closed without sharing', async () => {
    setShare(vi.fn(async () => Promise.reject(new DOMException('cancelled', 'AbortError'))));
    await openSession(await plan());
    await userEvent.click(screen.getByRole('button', { name: 'Share to chat' }));
    await waitFor(() => expect(navigator.share).toHaveBeenCalled());
    expect(clipboard).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('falls back to copying when sharing fails for another reason', async () => {
    setShare(vi.fn(async () => Promise.reject(new DOMException('not allowed', 'NotAllowedError'))));
    await openSession(await plan());
    await userEvent.click(screen.getByRole('button', { name: 'Share to chat' }));
    await screen.findByText('Details and link copied. Paste them into your chat.');
    expect(clipboard).toHaveBeenCalledTimes(1);
  });

  it('says so when it can neither share nor copy', async () => {
    clipboard.mockRejectedValue(new Error('denied'));
    await openSession(await plan());
    await userEvent.click(screen.getByRole('button', { name: 'Share to chat' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t share or copy from this browser.');
  });
});

describe('The calendar feed in Settings', () => {
  const openSettings = async (viewer?: string) => {
    group.open('/settings', viewer);
    await screen.findByRole('heading', { name: 'Settings' });
  };
  const feed = () => within(screen.getByRole('group', { name: 'Calendar feed' }));
  const feedLink = async () => ((await feed().findByLabelText('Calendar feed link')) as HTMLInputElement).value;

  it('shows the viewer’s own feed link, with links to subscribe', async () => {
    await openSettings('Ana');
    const key = await group.api.getFeedKey(group.token, group.ids['Ana']);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    const https = `${window.location.origin}/feed/${key}.ics`;
    expect(await feedLink()).toBe(https);
    const webcal = https.replace(/^https?:/, 'webcal:');
    expect(feed().getByRole('link', { name: 'Subscribe in Apple Calendar or Outlook' })).toHaveAttribute('href', webcal);
    const google = feed().getByRole('link', { name: 'Subscribe in Google Calendar' });
    expect(google).toHaveAttribute('href', `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`);
    expect(google).toHaveAttribute('target', '_blank');
  });

  it('explains what it holds, that it is one-way, and the delay', async () => {
    await openSettings('Ana');
    await feedLink();
    const section = screen.getByRole('group', { name: 'Calendar feed' });
    expect(section).toHaveTextContent('the planned sessions Ana is marked Going or Interested for');
    expect(section).toHaveTextContent('It is one-way: nothing you change in the calendar comes back here.');
    expect(section).toHaveTextContent('Google Calendar can take several hours.');
    expect(section).toHaveTextContent('It cannot open or change the group.');
  });

  it('gives each member their own link, and the group link is not in it', async () => {
    await openSettings('Ana');
    const ana = await feedLink();
    cleanup();
    await openSettings('Ben');
    const ben = await feedLink();
    expect(ben).not.toBe(ana);
    expect(ana).not.toContain(group.token);
    expect(ben).not.toContain(group.token);
  });

  it('copies the link', async () => {
    await openSettings('Ana');
    const link = await feedLink();
    await userEvent.click(feed().getByRole('button', { name: 'Copy link' }));
    expect(clipboard).toHaveBeenCalledWith(link);
    expect(await feed().findByText('Calendar link copied.')).toBeInTheDocument();
  });

  it('resets the link only after a confirm', async () => {
    await openSettings('Ana');
    const before = await feedLink();

    await userEvent.click(feed().getByRole('button', { name: 'Reset link' }));
    const firstDialog = screen.getByRole('alertdialog', { name: 'Reset your calendar link?' });
    expect(firstDialog).toHaveTextContent(
      'Calendars already subscribed to the old link stop updating. You will need to subscribe again with the new link.',
    );
    await userEvent.click(within(firstDialog).getByRole('button', { name: 'Keep' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await feedLink()).toBe(before);

    await userEvent.click(feed().getByRole('button', { name: 'Reset link' }));
    const secondDialog = screen.getByRole('alertdialog', { name: 'Reset your calendar link?' });
    await userEvent.click(within(secondDialog).getByRole('button', { name: 'Reset link' }));
    await feed().findByText('New link made. The old one no longer works: subscribe again with this one.');
    const after = await feedLink();
    expect(after).not.toBe(before);
    expect(after).toBe(`${window.location.origin}/feed/${await group.api.getFeedKey(group.token, group.ids['Ana'])}.ics`);
  });

  it('asks for a name first when nobody is chosen on this device', async () => {
    // Not through the harness, which always picks a viewer.
    render(
      <MemoryRouter initialEntries={[`/g/${group.token}/settings`]}>
        <App api={group.api} />
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { name: 'Settings' });
    expect(screen.getByRole('group', { name: 'Calendar feed' })).toHaveTextContent('Pick your name on Home first.');
    expect(feed().queryByRole('link')).not.toBeInTheDocument();
  });

  it('is linked from the Plan tab', async () => {
    group.open('/plan');
    await screen.findByRole('heading', { name: 'Plan' });
    expect(screen.getByRole('link', { name: 'See your sessions in your own calendar app' })).toHaveAttribute(
      'href',
      `/g/${group.token}/settings#calendar-feed`,
    );
  });
});

describe('Feed keys in the local stand-in', () => {
  it('are stable, per member, replaced by a reset, and never part of the group’s data', async () => {
    const { api, token, ids } = group;
    const ana = await api.getFeedKey(token, ids['Ana']);
    expect(await api.getFeedKey(token, ids['Ana'])).toBe(ana);
    expect(await api.getFeedKey(token, ids['Ben'])).not.toBe(ana);
    const fresh = await api.resetFeedKey(token, ids['Ana']);
    expect(fresh).not.toBe(ana);
    expect(await api.getFeedKey(token, ids['Ana'])).toBe(fresh);
    expect(JSON.stringify(await api.getGroupData(token))).not.toContain(fresh);
    await expect(api.getFeedKey(token, 'nobody')).rejects.toThrow('Member not found');
    await expect(api.getFeedKey('wrong', ids['Ana'])).rejects.toThrow('Unknown group link');
    await expect(api.resetFeedKey(token, 'nobody')).rejects.toThrow('Member not found');
  });
});
