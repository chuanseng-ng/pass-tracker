// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast } from './ToastContext';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function ToastTrigger() {
  const { showToast } = useToast();
  return (
    <button type="button" onClick={() => showToast('Use saved')}>
      Trigger
    </button>
  );
}

describe('ToastProvider', () => {
  it('shows a transient status toast and allows manual dismissal', () => {
    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    expect(screen.queryByRole('region', { name: 'Notification' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Trigger' }));

    expect(screen.getByRole('region', { name: 'Notification' })).toHaveTextContent('Use saved');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByRole('region', { name: 'Notification' })).not.toBeInTheDocument();
  });

  it('auto-dismisses the toast after 3500ms', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trigger' }));
    expect(screen.getByRole('region', { name: 'Notification' })).toHaveTextContent('Use saved');

    act(() => {
      vi.advanceTimersByTime(3500);
    });
    expect(screen.queryByRole('region', { name: 'Notification' })).not.toBeInTheDocument();
  });

  it('offsets the toast above Home’s stacked footer + tabs bar in styles.css', () => {
    const css = readFileSync('src/styles.css', 'utf8');
    expect(css).toMatch(/body:has\(\.footer\s*\+\s*\.tabs\)\s+\.toast-wrap\s*\{[^}]*bottom:\s*calc\(15[0-9]px/s);
  });
});
