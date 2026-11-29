import { Ticket } from '../components/PunchCard';
import { HeaderLink, Screen } from '../components/ui';
import { useGroup } from '../state/GroupContext';

function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

export function Overview() {
  const { token, data, ledger, gymColor } = useGroup();
  const base = `/g/${token}`;

  const gyms = data.gyms.map((gym) => {
    const balances = ledger.balances.filter((b) => b.gymId === gym.id);
    return {
      gym,
      remaining: balances.reduce((n, b) => n + b.remaining, 0),
      purchased: balances.reduce((n, b) => n + b.purchasedTotal, 0),
      lost: balances.reduce((n, b) => n + b.lost, 0),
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
      {withPasses.map(({ gym, remaining, purchased, lost, split }) => (
        <Ticket
          key={gym.id}
          color={gymColor(gym.id)}
          name={gym.name}
          total={purchased}
          left={remaining}
          lost={lost}
          sub={<div className="sub">{split.map((s) => `${s.name} ${s.remaining}`).join(' · ')}</div>}
        />
      ))}
      {withPasses.length === 0 && <p className="muted">Nobody has any passes left.</p>}
      {empty.length > 0 && withPasses.length > 0 && (
        <p className="sub">No passes left at {listNames(empty.map((g) => g.gym.name))}.</p>
      )}
    </Screen>
  );
}
