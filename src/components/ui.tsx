import { useId, type CSSProperties, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { gymColorVars, type GymColor } from '../lib/gymColors';

/** Turns backend error text into something a person can act on. */
export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  // The two currency guards: a currency can't change once amounts are recorded in it.
  if (/gym currency is locked/i.test(message)) {
    return 'This gym already has purchases with a price, so its currency can’t be changed: that would change what people owe. For another currency, add a new gym, or remove the prices from this gym’s purchases first.';
  }
  if (/group currency is locked/i.test(message)) {
    return 'This group already has prices or repayments in its main currency, so it can’t be changed: that would change what people owe. For a gym that charges another currency, set the currency on that gym instead.';
  }
  // The third: a price cannot follow a purchase to a gym in another currency.
  if (/price is in another currency/i.test(message)) {
    return 'This purchase has a price, and the gym you chose uses a different currency. Nothing is converted, so it can’t be moved with its price. Clear the price and save, then enter it again in the new currency.';
  }
  if (/three-letter code|_currency_code/i.test(message)) return 'Choose a currency from the list.';
  if (/unknown time zone/i.test(message)) return 'Choose a time zone from the list.';
  if (/session gym is locked/i.test(message)) {
    return 'Uses are already logged for this session, so it can’t be moved to another gym or place. Change the time or the note here, or plan a new session.';
  }
  // A gym that sessions were planned at (the database reports the constraint, the local adapter says so in words).
  if (/on table "gyms" violates.*on table "sessions"|has planned sessions/i.test(message)) {
    return 'Sessions are planned at this gym on the Plan tab, so it can’t be removed. Cancel those sessions first.';
  }
  if (/foreign key|has entries/i.test(message)) return 'This is still used by entries in History, so it can’t be removed.';
  if (/duplicate key|already a/i.test(message)) return 'That name is already in use.';
  if (/failed to fetch|networkerror/i.test(message)) return 'Could not reach the server. Check your connection and try again.';
  return message;
}

export type Tab = 'home' | 'plan' | 'history' | 'settle' | 'settings';

const TABS: { tab: Tab; to: string; label: string }[] = [
  { tab: 'home', to: '', label: 'Home' },
  { tab: 'plan', to: 'plan', label: 'Plan' },
  { tab: 'history', to: 'history', label: 'History' },
  { tab: 'settle', to: 'settle', label: 'Settle up' },
  { tab: 'settings', to: 'settings', label: 'Settings' },
];

interface ScreenProps {
  title: string;
  /** Small line above the title (the group name). */
  eyebrow?: string;
  /** Top-right control, e.g. Cancel. */
  action?: ReactNode;
  /** Highlighted bottom tab; omit for full-screen forms with no tab bar. */
  tab?: Tab;
  /** Buttons pinned above the tab bar / at the bottom of a form. */
  footer?: ReactNode;
  base: string;
  /** Show the app mark beside the title (Home). */
  mark?: boolean;
  children: ReactNode;
}

export function Screen({ title, eyebrow, action, tab, footer, base, mark, children }: ScreenProps) {
  return (
    <div className="app">
      <header className="header">
        <div className="header-title">
          {mark && <HoldMark />}
          <div>
            {eyebrow && <div className="eyebrow">{eyebrow}</div>}
            <h1>{title}</h1>
          </div>
        </div>
        {action}
      </header>
      <main className="page">{children}</main>
      {(footer || tab) && (
        <div className="bottom">
          {footer && <div className="footer">{footer}</div>}
          {tab && (
            <nav className="tabs" aria-label="Main">
              {TABS.map((t) => (
                <NavLink
                  key={t.tab}
                  to={`${base}/${t.to}`.replace(/\/$/, '')}
                  end
                  className={t.tab === tab ? 'tab tab-active' : 'tab'}
                  aria-current={t.tab === tab ? 'page' : undefined}
                >
                  {t.label}
                </NavLink>
              ))}
            </nav>
          )}
        </div>
      )}
    </div>
  );
}

export function HeaderLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link className="header-link" to={to}>
      {children}
    </Link>
  );
}

export interface Option {
  value: string;
  label: string;
  /** For a gym: shows its colour as a dot, and fills the chip with it when chosen. */
  color?: GymColor;
  /** Span the full width of a grid layout regardless of column count. */
  fullWidth?: boolean;
}

interface ChoiceProps {
  label: string;
  options: Option[];
  value: string | null;
  onChange: (value: string) => void;
  /** pills wrap; grid3/grid4 are equal-width tiles. */
  layout?: 'pills' | 'grid3' | 'grid4';
  tall?: boolean;
  /** Extra controls shown after the options (e.g. a "More" button). */
  extra?: ReactNode;
  empty?: string;
}

/** A single-choice group of buttons (one is "on"), as in the mockups. */
export function Choice({ label, options, value, onChange, layout = 'pills', tall, extra, empty }: ChoiceProps) {
  const id = useId();
  return (
    <div className="field">
      <div className="label" id={id}>
        {label}
      </div>
      {options.length === 0 && empty ? (
        <p className="hint">{empty}</p>
      ) : (
        <div className={`choice choice-${layout}`} role="radiogroup" aria-labelledby={id}>
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={o.value === value}
              className={`chip${layout === 'pills' ? '' : ' chip-tile'}${tall ? ' chip-tall' : ''}${o.color ? ' chip-gym gymc' : ''}${o.fullWidth ? ' chip-full' : ''}`}
              style={o.color ? (gymColorVars(o.color) as CSSProperties) : undefined}
              onClick={() => onChange(o.value)}
            >
              {o.color && <span className="dot" aria-hidden="true" />}
              {o.label}
            </button>
          ))}
          {extra}
        </div>
      )}
    </div>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'date' | 'time' | 'number';
  inputMode?: 'numeric' | 'decimal' | 'text';
  error?: string | null;
  placeholder?: string;
  min?: string;
  required?: boolean;
}

export function TextField({ label, value, onChange, type = 'text', inputMode, error, placeholder, min, required }: TextFieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        type={type}
        inputMode={inputMode}
        value={value}
        min={min}
        required={required}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && (
        <div className="field-error" id={`${id}-error`} role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

interface SelectFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
  /** Hide the label visually (it stays the control's accessible name). */
  hideLabel?: boolean;
}

/** A labelled drop-down, for a choice with too many options for chips (currencies). */
export function SelectField({ label, value, onChange, options, disabled, hideLabel }: SelectFieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label className={hideLabel ? 'visually-hidden' : 'label'} htmlFor={id}>
        {label}
      </label>
      <select id={id} className="input select" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Note({ tone = 'info', children }: { tone?: 'info' | 'warning'; children: ReactNode }) {
  return (
    <div className={`note note-${tone}`} role={tone === 'warning' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

/**
 * The app mark: a climbing hold with its bolt hole. Decoration beside a
 * title, so it is hidden from screen readers.
 */
export function HoldMark({ size = 34 }: { size?: number }) {
  return (
    <svg className="hold-mark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path className="hold-mark-body" d="M4 10c1-5 7-7 12-5s6 7 3 11-9 6-13 3-3-5-2-9z" />
      <circle className="hold-mark-bolt" cx="12" cy="12" r="2.2" />
    </svg>
  );
}

/** A small stamped label for a status word. The text is upper-cased by the stylesheet. */
export function Stamp({ outline, children }: { outline?: boolean; children: ReactNode }) {
  return <span className={outline ? 'stamp stamp-outline' : 'stamp'}>{children}</span>;
}

/** A stamp followed by the sentences it labels (Home's "Expiring soon"). */
export function StampedNote({ stamp, children }: { stamp: string; children: ReactNode }) {
  return (
    <div className="stamped">
      <Stamp>{stamp}</Stamp>
      <div className="stamped-text">{children}</div>
    </div>
  );
}

/** Trailing chevron indicator for navigable rows and cards; decorative only. */
export function Chevron() {
  return (
    <svg className="chevron" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
