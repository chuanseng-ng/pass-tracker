import type { CSSProperties, ReactNode } from 'react';
import { gymColorVars, type GymColor } from '../lib/gymColors';

/** Above this many passes the holes give way to a compact bar, so the page stays a sensible length. */
export const MAX_HOLES = 150;

/** Inline style that gives an element (with class `gymc`) its gym colour. */
export function gymStyle(color: GymColor): CSSProperties {
  return gymColorVars(color) as CSSProperties;
}

interface HolesProps {
  /** Every pass bought. */
  total: number;
  /** Passes still usable. */
  left: number;
  /** Passes that expired unused. */
  lost?: number;
  /** How many of the passes left are about to be used (ringed), on Log a use. */
  next?: number;
}

/**
 * One hole per pass bought: used ones first (punched out), then any that
 * expired unused (struck through), then the ones left (solid, gym colour).
 * Decoration only; the numbers beside it carry the meaning, so it is hidden
 * from screen readers. Must sit inside an element with the class `gymc`.
 */
export function PunchHoles({ total, left, lost = 0, next = 0 }: HolesProps) {
  if (!(total > 0)) return null;
  const leftCount = Math.max(0, Math.min(left, total));
  const lostCount = Math.max(0, Math.min(lost, total - leftCount));
  const usedCount = total - leftCount - lostCount;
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
    ...Array<string>(lostCount).fill('hole hole-lost'),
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
}

/** A pass balance drawn as a ticket: header, tear-off line, then the holes. */
export function Ticket({ color, name, sub, total, left, lost, next }: TicketProps) {
  return (
    <div className="card ticket gymc" style={gymStyle(color)}>
      <div className="ticket-head">
        <span className="gym-bar" aria-hidden="true" />
        <div className="ticket-text">
          <div className="ticket-name">{name}</div>
          {sub}
        </div>
        <div className="ticket-count">
          <strong>{left}</strong> <span className="muted">of {total} left</span>
        </div>
      </div>
      {total > 0 && (
        <div className="ticket-holes">
          <PunchHoles total={total} left={left} lost={lost} next={next} />
        </div>
      )}
    </div>
  );
}
