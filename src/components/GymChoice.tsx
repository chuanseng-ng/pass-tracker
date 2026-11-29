import { useState } from 'react';
import type { Gym } from '../core/ledger';
import { useGroup } from '../state/GroupContext';
import { Choice } from './ui';

const VISIBLE = 5;

/**
 * Gym picker: the most relevant few as chips, the rest behind "More".
 * `first` decides which gyms are worth showing up front.
 */
export function GymChoice({
  gyms,
  value,
  onChange,
  first,
}: {
  gyms: Gym[];
  value: string;
  onChange: (gymId: string) => void;
  first: (gymId: string) => boolean;
}) {
  const { gymColor } = useGroup();
  const [expanded, setExpanded] = useState(false);
  const ordered = [...gyms].sort((a, b) => Number(first(b.id)) - Number(first(a.id)));
  const collapsible = ordered.length > VISIBLE + 1;
  const visible =
    !collapsible || expanded ? ordered : ordered.filter((gym, index) => index < VISIBLE || gym.id === value);

  return (
    <Choice
      label="Gym"
      options={visible.map((g) => ({ value: g.id, label: g.name, color: gymColor(g.id) }))}
      value={value}
      onChange={onChange}
      empty="No gyms yet. Add one in Settings."
      extra={
        collapsible && (
          <button type="button" className="chip chip-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Fewer' : 'More'}
          </button>
        )
      }
    />
  );
}
