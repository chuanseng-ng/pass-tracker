import { Ticket } from '../components/PunchCard';
import { HeaderLink, Screen } from '../components/ui';
import { joinList } from '../lib/format';
import { useGroup } from '../state/GroupContext';

export function Overview() {
  const { token, data, ledger, gymColor } = useGroup();
  const base = `/g/${token}`;

  const gyms = data.gyms.map((gym) => {
    const balances = ledger.balances.filter((b) => b.gymId === gym.id);
    return {
      gym,
      remaining: balances.reduce((n, b) => n + b.remaining, 0),
      total: balances.reduce((n, b) => n + b.validTotal, 0),
      split: data.members
        .map((m) => ({ name: m.name, remaining: balances.find((b) => b.ownerId === m.id)?.remaining ?? 0 }))
        .filter((s) => s.remaining > 0),
    };
  });
  const withPasses = gyms.filter((g) => g.remaining > 0).sort((a, b) => b.remaining - a.remaining);
  const empty = gyms.filter((g) => g.remaining === 0);

  return (
    <Screen
      title="Group overview"
      eyebrow={data.group.name}
      tab="home"
      base={base}
      action={<HeaderLink to={base}>My passes</HeaderLink>}
    >
      {withPasses.map(({ gym, remaining, total, split }) => (
        <Ticket
          key={gym.id}
          color={gymColor(gym.id)}
          name={gym.name}
          total={total}
          left={remaining}
          sub={<div className="sub">{split.map((s) => `${s.name} ${s.remaining}`).join(' · ')}</div>}
        />
      ))}
      {withPasses.length === 0 && <p className="muted">Nobody has any passes left.</p>}
      {empty.length > 0 && withPasses.length > 0 && (
        <p className="sub">No passes left at {joinList(empty.map((g) => g.gym.name), 'or')}.</p>
      )}
    </Screen>
  );
}
