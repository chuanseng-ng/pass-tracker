import { useId, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';

/** Turns backend error text into something a person can act on. */
export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/foreign key|has entries/i.test(message)) return 'This is still used by entries in History, so it can’t be removed.';
  if (/duplicate key|already a/i.test(message)) return 'That name is already in use.';
  if (/failed to fetch|networkerror/i.test(message)) return 'Could not reach the server. Check your connection and try again.';
  return message;
}

export type Tab = 'home' | 'history' | 'settle' | 'settings';

const TABS: { tab: Tab; to: string; label: string }[] = [
  { tab: 'home', to: '', label: 'Home' },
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
  children: ReactNode;
}

export function Screen({ title, eyebrow, action, tab, footer, base, children }: ScreenProps) {
  return (
    <div className="app">
      <header className="header">
        <div>
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          <h1>{title}</h1>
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
              className={`chip${layout === 'pills' ? '' : ' chip-tile'}${tall ? ' chip-tall' : ''}`}
              onClick={() => onChange(o.value)}
            >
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
  type?: 'text' | 'date' | 'number';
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

export function Note({ tone = 'info', children }: { tone?: 'info' | 'warning'; children: ReactNode }) {
  return (
    <div className={`note note-${tone}`} role={tone === 'warning' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function Meter({ value, total }: { value: number; total: number }) {
  const percent = total > 0 ? Math.max(0, Math.min(100, Math.round((value / total) * 100))) : 0;
  return (
    <div className="meter" aria-hidden="true">
      <div className="meter-fill" style={{ width: `${percent}%` }} />
    </div>
  );
}
