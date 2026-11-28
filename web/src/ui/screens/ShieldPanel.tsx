import { Check, Lock } from 'lucide-react';
import { useState } from 'react';
import { chipText } from '../components/chips';
import type { NameCandidate } from '../../core/nameCandidates';
import { detailsKeptOnDevice } from '../../core/shieldView';
import type { EntityMap, EntityType } from '../../core/types';
import { useCalm } from '../motion/hooks';
import { Button } from '../primitives/Button';
import { Switch } from '../primitives/Switch';
import CountUp from '../vendor/reactbits/CountUp';
import { ShieldBadge } from './parts';
import { TYPE_NAMES } from './lib';

const GROUPS: { title: string; types: EntityType[] }[] = [
  { title: 'People', types: ['PERSON'] },
  { title: 'Organisations', types: ['ORG'] },
  { title: 'Addresses', types: ['ADDRESS'] },
  { title: 'ID numbers', types: ['ID'] },
  { title: 'Contact details', types: ['EMAIL', 'PHONE', 'URL'] },
  { title: 'Accounts', types: ['ACCOUNT'] },
];

/** "23 details will stay on this device", counting from the last value to the new one. */
export function WithheldCount({ count }: { count: number }) {
  const calm = useCalm();
  const [span, setSpan] = useState({ from: count, to: count });
  if (span.to !== count) setSpan({ from: span.to, to: count });
  const from = span.from;
  return (
    <p className="text-body text-fg" aria-live="polite">
      <span className="text-title font-semibold tabular-nums">
        {calm || from === count ? (
          count
        ) : (
          <CountUp key={count} from={from} to={count} duration={0.6} trigger="load" />
        )}
      </span>{' '}
      {count === 1 ? 'detail' : 'details'} will stay on this device
    </p>
  );
}

/** The Shield screen's side panel: badge, count, possible names, groups with switches. */
export function ShieldPanel({
  map,
  possible,
  editable,
  onToggle,
  onMaskTypes,
  onMaskPossible,
  onIgnorePossible,
}: {
  map: EntityMap;
  possible: readonly NameCandidate[];
  editable: boolean;
  onToggle: (id: string) => void;
  onMaskTypes: (types: EntityType[], on: boolean) => void;
  onMaskPossible: (c: NameCandidate) => void;
  /** Full shield only: hides a possible name without masking it. */
  onIgnorePossible?: (c: NameCandidate) => void;
}) {
  /** The entity a possible name became (masked by default), if it is in the map. */
  const entityFor = (c: NameCandidate) =>
    map.entities.find((e) => e.type === 'PERSON' && e.value === c.text);
  const typeOn = (t: EntityType) => {
    const list = map.entities.filter((e) => e.type === t);
    return list.length > 0 && list.every((e) => e.enabled);
  };
  const has = (t: EntityType) => map.entities.some((e) => e.type === t);

  return (
    <div className="flex flex-col gap-6">
      <h2 className="sr-only">Masking details</h2>
      <ShieldBadge level={map.shieldLevel} />
      {!editable && (
        <p className="flex items-start gap-2 rounded-control bg-raised px-3 py-2 text-caption text-fg-2">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          Locked because the review has started. Start over to change the masking.
        </p>
      )}
      <WithheldCount count={detailsKeptOnDevice(map)} />

      {/* Full shield: the on-device model said these are not names, so they are shown, not masked. */}
      {possible.length > 0 && map.shieldLevel === 'full' && (
        <section aria-labelledby="possible-title">
          <h3 id="possible-title" className="text-caption font-medium text-fg">
            Possible names: check these
          </h3>
          <ul className="mt-2 flex flex-col gap-2">
            {possible.map((c) => (
              <li
                key={c.text}
                className="flex items-center justify-between gap-2 rounded-control border border-dashed border-line-strong px-3 py-2"
              >
                <span className="min-w-0 truncate text-body text-fg">{c.text}</span>
                {editable && (
                  <span className="flex shrink-0 gap-1">
                    <Button size="sm" variant="secondary" onClick={() => onMaskPossible(c)}>
                      <Check className="size-3.5" aria-hidden="true" />
                      Mask
                    </Button>
                    {onIgnorePossible && (
                      <Button size="sm" variant="ghost" onClick={() => onIgnorePossible(c)}>
                        Ignore
                      </Button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Basic shield: no model checked them, so they are masked by default; Unmask a false positive. */}
      {possible.length > 0 && map.shieldLevel === 'basic' && (
        <section aria-labelledby="possible-title">
          <h3 id="possible-title" className="text-caption font-medium text-fg">
            Possible names: masked, check these
          </h3>
          <p className="mt-1 text-caption text-fg-2">
            No model confirmed these, so they are masked to be safe. Unmask any that is not a
            person’s name.
          </p>
          <ul className="mt-2 flex flex-col gap-2">
            {possible.map((c) => {
              const e = entityFor(c);
              const masked = e?.enabled === true;
              return (
                <li
                  key={c.text}
                  className="flex items-center justify-between gap-2 rounded-control border border-dashed border-line-strong px-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-body text-fg">{c.text}</span>
                    <span className="block font-mono text-caption text-fg-3">
                      {masked && e ? chipText(e.placeholder) : 'Sent as written'}
                    </span>
                  </span>
                  {editable && (
                    <span className="flex shrink-0 gap-1">
                      {masked && e ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onToggle(e.id)}
                          aria-label={`Unmask ${c.text}`}
                        >
                          Unmask
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => (e ? onToggle(e.id) : onMaskPossible(c))}
                          aria-label={`Mask ${c.text}`}
                        >
                          <Check className="size-3.5" aria-hidden="true" />
                          Mask
                        </Button>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {GROUPS.map((g) => {
        const items = map.entities.filter((e) => g.types.includes(e.type));
        if (items.length === 0) return null;
        return (
          <section key={g.title} aria-label={g.title}>
            <h3 className="text-caption font-medium text-fg">
              {g.title} <span className="text-fg-3">({items.length})</span>
            </h3>
            <ul className="mt-2 flex flex-col divide-y divide-line">
              {items.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate text-body text-fg">{e.value}</span>
                    <span className="block font-mono text-caption text-fg-3">
                      {e.enabled ? chipText(e.placeholder) : 'Sent as written'}
                    </span>
                  </span>
                  <Switch
                    checked={e.enabled}
                    disabled={!editable}
                    onCheckedChange={() => onToggle(e.id)}
                    aria-label={`Mask ${TYPE_NAMES[e.type].toLowerCase()} ${e.value}`}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <section aria-labelledby="dates-title" className="rounded-card border border-line p-4">
        <h3 id="dates-title" className="text-caption font-medium text-fg">
          Dates and amounts
        </h3>
        <p className="mt-1 text-caption text-fg-2">
          The review is more useful when it can see dates and amounts.
        </p>
        <div className="mt-3 flex flex-col gap-3">
          {(
            [
              ['DATE', 'Mask dates'],
              ['MONEY', 'Mask amounts'],
            ] as const
          ).map(([t, label]) => (
            <label key={t} className="flex items-center justify-between gap-3 text-body text-fg">
              <span>
                {label}
                {!has(t) && <span className="ml-1 text-caption text-fg-3">(none found)</span>}
              </span>
              <Switch
                checked={typeOn(t)}
                disabled={!editable || !has(t)}
                onCheckedChange={(on) => onMaskTypes([t], on)}
              />
            </label>
          ))}
        </div>
      </section>
    </div>
  );
}
