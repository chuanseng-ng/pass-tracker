import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';
import type { GroupData } from '../core/ledger';
import type { DataApi } from '../data/api';
import { createLocalAdapter } from '../data/localAdapter';

/** A made-up group held in memory, for component tests. */
export interface TestGroup {
  api: DataApi;
  token: string;
  /** Member, gym and outlet ids by name. */
  ids: Record<string, string>;
  data: () => Promise<GroupData>;
  /** Render the real app at a path inside the group, e.g. "/use". */
  open: (path: string, viewer?: string) => void;
}

export async function makeGroup(): Promise<TestGroup> {
  const api = createLocalAdapter();
  const group = await api.createGroup('Test Climbers', ['Ana', 'Ben', 'Cho']);
  const token = group.share_token;
  const ids: Record<string, string> = {};
  for (const m of (await api.getGroupData(token)).members) ids[m.name] = m.id;

  const hall = await api.saveGym(token, { name: 'Boulder Hall', default_validity_days: 90 });
  const lab = await api.saveGym(token, { name: 'Cliff Lab', default_validity_days: null });
  ids['Boulder Hall'] = hall.id;
  ids['Cliff Lab'] = lab.id;
  ids['East'] = (await api.saveOutlet(token, { gym_id: hall.id, name: 'East' })).id;
  ids['West'] = (await api.saveOutlet(token, { gym_id: hall.id, name: 'West' })).id;
  ids['Quay'] = (await api.saveOutlet(token, { gym_id: lab.id, name: 'Quay' })).id;

  return {
    api,
    token,
    ids,
    data: () => api.getGroupData(token),
    open(path, viewer = 'Ana') {
      window.localStorage.setItem(`pass-tracker:viewer:${group.id}`, ids[viewer]);
      render(
        <MemoryRouter initialEntries={[`/g/${token}${path}`]}>
          <App api={api} />
        </MemoryRouter>,
      );
    },
  };
}
