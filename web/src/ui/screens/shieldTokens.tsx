// The interactive marks on the Shield screen's document: masked chips, unmasked values and
// possible names. Original values appear only on this device (tooltips and popovers).
import { Check, EyeOff, Shuffle, UserRound, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { chipA11y, chipText } from '../components/chips';
import { Bracketed } from '../components/EntityChip';
import { MaskedValue, type MaskState } from '../components/MaskedValue';
import type { NameCandidate } from '../../core/nameCandidates';
import type { Entity, EntityType } from '../../core/types';
import { cn } from '../lib/cn';
import { useCalm } from '../motion/hooks';
import { Button } from '../primitives/Button';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '../primitives/Popover';
import { Tooltip } from '../primitives/Tooltip';
import { CHIPS, type ChipKind } from '../theme/palette';
import { TYPE_NAMES, kindOf } from './lib';

/** A value resolving into its chip once, after `delay` ms: the decrypt moment while masking. */
export function DecryptValue({
  value,
  type,
  placeholder,
  delay,
}: {
  value: string;
  type: EntityType;
  placeholder: string;
  delay: number;
}) {
  const calm = useCalm();
  const [state, setState] = useState<MaskState>(calm ? 'masked' : 'raw');
  useEffect(() => {
    if (calm) return;
    const a = window.setTimeout(() => setState('detected'), delay);
    const b = window.setTimeout(() => setState('masked'), delay + 280);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [calm, delay]);
  return <MaskedValue value={value} kind={kindOf(type)} placeholder={placeholder} state={state} />;
}

const chipStyle = (kind: ChipKind) => ({
  background: `var(--chip-${kind}-bg)`,
  boxShadow: `inset 0 0 0 1px var(--chip-${kind}-line)`,
  color: `var(--chip-${kind}-ink)`,
});

const CHANGEABLE: EntityType[] = [
  'PERSON',
  'ORG',
  'ADDRESS',
  'ID',
  'EMAIL',
  'PHONE',
  'ACCOUNT',
  'URL',
];

/** A masked value: hover or focus shows the original (local only); click to unmask or retype. */
export function EntityToken({
  entity,
  text,
  onToggle,
  onRetype,
  readOnly = false,
}: {
  entity: Entity;
  text: string;
  onToggle: () => void;
  onRetype: (type: EntityType) => void;
  readOnly?: boolean;
}) {
  const kind = kindOf(entity.type);
  const label = chipText(entity.placeholder);

  if (!entity.enabled) {
    if (entity.type === 'DATE' || entity.type === 'MONEY' || readOnly) return <>{text}</>;
    return (
      <Popover>
        <Tooltip label="Not masked: this is sent as written">
          <PopoverTrigger asChild>
            <button
              type="button"
              className="rounded-[3px] underline decoration-ink-muted decoration-dotted underline-offset-4 hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]"
            >
              {text}
            </button>
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent align="start" aria-label={`Options for ${text}`}>
          <p className="text-caption text-fg-2">Not masked. The cloud review would see:</p>
          <p className="mt-1 font-serif text-body text-fg">{text}</p>
          <PopoverClose asChild>
            <Button size="sm" variant="primary" className="mt-4" onClick={onToggle}>
              <EyeOff className="size-3.5" aria-hidden="true" />
              Mask again as {label}
            </Button>
          </PopoverClose>
        </PopoverContent>
      </Popover>
    );
  }

  const chip = (
    <span
      className="inline-flex items-center rounded-[7px] px-1.5 py-px align-baseline font-mono text-[length:max(0.8em,0.8125rem)] leading-[1.45] font-medium tracking-[0.01em] whitespace-nowrap"
      style={chipStyle(kind)}
      {...chipA11y(CHIPS[kind].label, label)}
    >
      <Bracketed>{label}</Bracketed>
    </span>
  );
  if (readOnly) return chip;

  return (
    <Popover>
      <Tooltip
        label={
          <span>
            <span className="font-medium">{text}</span> · stays on this device
          </span>
        }
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`${TYPE_NAMES[entity.type]} hidden as ${label}. Options`}
            className="rounded-[7px] align-baseline transition-transform hover:-translate-y-px"
          >
            {chip}
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="start" aria-label={`Options for ${label}`}>
        <p className="font-mono text-caption text-fg-3">{label} · on this device only</p>
        <p className="mt-1 font-serif text-body text-fg">{text}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <PopoverClose asChild>
            <Button size="sm" variant="secondary" onClick={onToggle}>
              <X className="size-3.5" aria-hidden="true" />
              Unmask
            </Button>
          </PopoverClose>
        </div>
        <p className="mt-4 text-caption text-fg-2">
          <Shuffle className="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />
          Change type
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Change type">
          {CHANGEABLE.map((t) => (
            <PopoverClose asChild key={t}>
              <button
                type="button"
                aria-pressed={t === entity.type}
                onClick={() => onRetype(t)}
                className={cn(
                  'rounded-full px-2.5 py-1 text-caption',
                  t === entity.type
                    ? 'bg-accent-wash text-accent-ink'
                    : 'text-fg-2 shadow-[inset_0_0_0_1px_var(--line-strong)] hover:text-fg',
                )}
              >
                {TYPE_NAMES[t]}
              </button>
            </PopoverClose>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** A possible name from the safety net: dashed outline, one-click Mask or Ignore. */
export function PossibleToken({
  candidate,
  text,
  onMask,
  onIgnore,
}: {
  candidate: NameCandidate;
  text: string;
  onMask: () => void;
  onIgnore: () => void;
}) {
  return (
    <Popover>
      <Tooltip label="Possible name: check this">
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Possible name: ${text}. Check this`}
            className="rounded-[5px] px-0.5 outline-1 outline-offset-1 outline-[color-mix(in_srgb,var(--chip-person-ink)_70%,transparent)] [outline-style:dashed] hover:bg-[color-mix(in_srgb,var(--chip-person-bg)_70%,transparent)]"
          >
            {text}
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="start" aria-label={`Possible name ${candidate.text}`}>
        <p className="flex items-center gap-1.5 text-caption font-medium text-fg">
          <UserRound className="size-3.5" aria-hidden="true" />
          Possible name: check this
        </p>
        <p className="mt-1 text-caption text-fg-2">
          The on-device model was not sure. If it is a person, mask it.
        </p>
        <div className="mt-4 flex gap-2">
          <PopoverClose asChild>
            <Button size="sm" variant="primary" onClick={onMask}>
              <Check className="size-3.5" aria-hidden="true" />
              Mask
            </Button>
          </PopoverClose>
          <PopoverClose asChild>
            <Button size="sm" variant="ghost" onClick={onIgnore}>
              Ignore
            </Button>
          </PopoverClose>
        </div>
      </PopoverContent>
    </Popover>
  );
}
