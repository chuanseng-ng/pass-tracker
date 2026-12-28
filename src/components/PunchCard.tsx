import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { gymColorVars, type GymColor } from '../lib/gymColors';

/** Above this many passes the holes give way to a compact bar, so the page stays a sensible length. */
export const MAX_HOLES = 150;

/** Inline style that gives an element (with class `gymc`) its gym colour. */
export function gymStyle(color: GymColor): CSSProperties {
  return gymColorVars(color) as CSSProperties;
}

interface HolesProps {
  /** Passes bought in the purchases that are still valid (not used up, not expired). */
  total: number;
  /** Passes still usable. */
  left: number;
  /** How many of the passes left are about to be used (ringed), on Log a use. */
  next?: number;
}

/**
 * One hole per pass in the purchases still valid: used ones first (punched
 * out), then the ones left (solid, gym colour).
 * Decoration only; the numbers beside it carry the meaning, so it is hidden
 * from screen readers. Must sit inside an element with the class `gymc`.
 */
export function PunchHoles({ total, left, next = 0 }: HolesProps) {
  if (!(total > 0)) return null;
  const leftCount = Math.max(0, Math.min(left, total));
  const usedCount = total - leftCount;
  const nextCount = Math.max(0, Math.min(next, leftCount));

  if (total > MAX_HOLES) {
    return (
      <span className="punch-bar" aria-hidden="true" data-testid="punch-bar">
        <span className="punch-bar-fill" style={{ width: `${Math.round((leftCount / total) * 100)}%` }} />
      </span>
    );
  }
  const holes: string[] = [
    ...Array<string>(usedCount).fill('hole hole-used'),
    ...Array<string>(nextCount).fill('hole hole-next'),
    ...Array<string>(leftCount - nextCount).fill('hole hole-left'),
  ];
  return (
    // Spans, so the holes can also sit inside a button (Log a use).
    <span className="holes" aria-hidden="true" data-testid="punch-holes">
      {holes.map((className, index) => (
        <span key={index} className={className} />
      ))}
    </span>
  );
}

interface TicketProps extends HolesProps {
  color: GymColor;
  name: string;
  /** The line under the name (expiry, or who holds what). */
  sub?: ReactNode;
  /** Optional route to navigate to when tapping the ticket (e.g. Log a use for this gym). */
  to?: string;
}

/** A pass balance drawn as a ticket: header, tear-off line, then the holes. */
export function Ticket({ color, name, sub, total, left, next, to }: TicketProps) {
  const content = (
    <>
      <div className="ticket-head">
        <span className="gym-bar" aria-hidden="true" />
        <div className="ticket-text">
          <div className="ticket-name">{name}</div>
          {sub}
        </div>
        <div className="ticket-count">
          <strong>{left}</strong> <span className="muted">{total > 0 ? `of ${total} left` : 'left'}</span>
        </div>
        {to && (
          <span className="chevron" aria-hidden="true">
            ›
          </span>
        )}
      </div>
      {total > 0 && (
        <div className="ticket-holes">
          <PunchHoles total={total} left={left} next={next} />
        </div>
      )}
    </>
  );

  if (to) {
    return (
      <Link className="card ticket ticket-link gymc" style={gymStyle(color)} to={to}>
        {content}
      </Link>
    );
  }

  return (
    <div className="card ticket gymc" style={gymStyle(color)}>
      {content}
    </div>
  );
}
