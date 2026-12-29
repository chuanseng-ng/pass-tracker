// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { makeGroup } from '../test/harness';

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(cleanup);

describe('Settings IA, disclosures, and copy polish', () => {
  it('places Calendar feed in its own Your calendar section separate from This device', async () => {
    const group = await makeGroup();
    const data = await group.data();
    window.localStorage.setItem(`pass-tracker:viewer:${data.group.id}`, group.ids.Ana);

    const { container } = render(
      <MemoryRouter initialEntries={[`/g/${group.token}/settings`]}>
        <App api={group.api} />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Settings' });
    await screen.findByLabelText('Calendar feed link');

    const yourCalendar = screen.getByRole('heading', { name: 'Your calendar' });
    const thisDevice = screen.getByRole('heading', { name: 'This device' });
    expect(yourCalendar.compareDocumentPosition(thisDevice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const feedGroup = screen.getByRole('group', { name: 'Calendar feed' });
    expect(yourCalendar.compareDocumentPosition(feedGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(feedGroup.compareDocumentPosition(thisDevice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(container.querySelectorAll('details.disclosure').length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText(/in the README/i)).not.toBeInTheDocument();
  });

  it('visually marks the viewer chip with a dedicated you tag', async () => {
    const group = await makeGroup();
    const data = await group.data();
    window.localStorage.setItem(`pass-tracker:viewer:${data.group.id}`, group.ids.Ana);

    render(
      <MemoryRouter initialEntries={[`/g/${group.token}/settings`]}>
        <App api={group.api} />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Settings' });
    const viewerChip = screen.getByRole('button', { name: 'Ana (you): edit' });
    expect(viewerChip).toHaveClass('member-chip-you');
    expect(viewerChip.querySelector('.member-you-tag')).toHaveTextContent('you');
  });
});
