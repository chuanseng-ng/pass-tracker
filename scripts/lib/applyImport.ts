import type { DataApi } from '../../src/data/api';
import type { ImportPlan } from './mapWorkbook';

export interface ImportResult {
  membersAdded: number;
  gymsAdded: number;
  outletsAdded: number;
  purchasesAdded: number;
  usesAdded: number;
}

const lower = (s: string) => s.toLowerCase();

/**
 * Writes an import plan into an existing group through the normal data
 * interface. Members, gyms and outlets are matched by name and created only
 * when missing. Imported uses are always by the owner (the spreadsheet never
 * recorded who climbed), and nothing is checked against balances: history
 * goes in as it is.
 */
export async function applyImport(
  api: DataApi,
  token: string,
  plan: ImportPlan,
  options: { force?: boolean } = {},
): Promise<ImportResult> {
  const data = await api.getGroupData(token);
  if (!options.force && (data.purchases.length > 0 || data.uses.length > 0)) {
    throw new Error(
      `Group "${data.group.name}" already has ${data.purchases.length} purchases and ${data.uses.length} uses. ` +
        'Importing again would duplicate history. Use --force if that is really what you want.',
    );
  }
  const result: ImportResult = { membersAdded: 0, gymsAdded: 0, outletsAdded: 0, purchasesAdded: 0, usesAdded: 0 };

  const memberIds = new Map(data.members.map((m) => [lower(m.name), m.id]));
  for (const name of plan.members) {
    if (memberIds.has(lower(name))) continue;
    memberIds.set(lower(name), (await api.saveMember(token, { name })).id);
    result.membersAdded++;
  }

  const gymIds = new Map(data.gyms.map((g) => [lower(g.name), g.id]));
  const outletIds = new Map(data.outlets.map((o) => [`${o.gym_id}|${lower(o.name)}`, o.id]));
  for (const gym of plan.gyms) {
    let gymId = gymIds.get(lower(gym.name));
    if (!gymId) {
      gymId = (await api.saveGym(token, { name: gym.name, default_validity_days: null })).id;
      gymIds.set(lower(gym.name), gymId);
      result.gymsAdded++;
    }
    for (const outlet of gym.outlets) {
      const key = `${gymId}|${lower(outlet)}`;
      if (outletIds.has(key)) continue;
      outletIds.set(key, (await api.saveOutlet(token, { gym_id: gymId, name: outlet })).id);
      result.outletsAdded++;
    }
  }

  const ids = (entry: { gym: string; outlet: string | null; owner: string }) => {
    const gym_id = gymIds.get(lower(entry.gym));
    const owner_id = memberIds.get(lower(entry.owner));
    if (!gym_id || !owner_id) throw new Error(`Plan refers to unknown gym "${entry.gym}" or member "${entry.owner}"`);
    const outlet_id = entry.outlet ? (outletIds.get(`${gym_id}|${lower(entry.outlet)}`) ?? null) : null;
    return { gym_id, owner_id, outlet_id };
  };

  for (const p of plan.purchases) {
    await api.savePurchase(token, {
      ...ids(p),
      purchased_on: p.date,
      pass_count: p.passCount,
      total_price_cents: p.totalPriceCents,
      expires_on: null,
    });
    result.purchasesAdded++;
  }
  for (const u of plan.uses) {
    const target = ids(u);
    await api.saveUse(token, { ...target, used_by_id: target.owner_id, used_on: u.date, pass_count: u.passCount });
    result.usesAdded++;
  }
  return result;
}
