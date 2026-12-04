import type { CSSProperties } from 'react';
import type { Session } from '../core/ledger';
import type { SessionStatus } from '../lib/calendar';
import type { GymColor } from '../lib/gymColors';
import type { SessionWhen } from '../lib/timezones';
import { gymStyle } from './PunchCard';
import { Stamp } from './ui';

/**
 * The colour of a session: its gym's, or a neutral grey for a one-time place.
 * Spread onto the element that carries the colour (a card, a dot, a bar).
 */
export function sessionColor(
  session: Pick<Session, 'gym_id'>,
  gymColor: (gymId: string) => GymColor,
): { className: string; style?: CSSProperties } {
  return session.gym_id === null ? { className: 'placec' } : { className: 'gymc', style: gymStyle(gymColor(session.gym_id)) };
}

/** PLANNED, CLIMBED or NOT LOGGED. */
export function StatusStamp({ status }: { status: SessionStatus }) {
  if (status === 'climbed') return <Stamp>Climbed</Stamp>;
  return <Stamp outline>{status === 'not-logged' ? 'Not logged' : 'Planned'}</Stamp>;
}

/**
 * When a session is: its time at the place, the zone's name when the viewer
 * is somewhere else, and then the viewer's own time on a line of its own.
 */
export function SessionTime({ when, always }: { when: SessionWhen; /** Name the zone even when it is the viewer's own. */ always?: boolean }) {
  return (
    <>
      <span className="session-time">
        {when.time}
        {when.timed && (always || when.forYou) && <span className="muted"> · {when.zoneLabel}</span>}
      </span>
      {when.forYou && <span className="sub session-for-you">{when.forYou}</span>}
    </>
  );
}
