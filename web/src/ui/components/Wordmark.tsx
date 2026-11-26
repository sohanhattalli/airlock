import { cn } from '../lib/cn';

/** The chamber glyph: a sealed chamber, two doors, and the packet waiting between them. */
export function ChamberGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={cn('size-5', className)} aria-hidden="true" fill="none">
      <rect
        x="1.75"
        y="3.75"
        width="16.5"
        height="12.5"
        rx="3.75"
        stroke="currentColor"
        strokeOpacity="0.5"
        strokeWidth="1.5"
      />
      <path d="M7 7v6M13 7v6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="10" cy="10" r="1.6" fill="var(--accent)" />
    </svg>
  );
}

/** The Airlock wordmark: the glyph and the name set in Geist, tight. Text, so it scales and reads. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-fg', className)}>
      <ChamberGlyph />
      <span className="text-[1.0625rem] font-semibold tracking-[-0.03em]">Airlock</span>
    </span>
  );
}
