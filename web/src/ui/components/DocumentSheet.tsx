import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { DOCUMENT_SHEET_ID, spring } from '../motion/presets';

/**
 * The document: warm paper, dark ink, Source Serif, the brightest object on screen. There is one
 * per screen and they share a layoutId, so it travels Home → Shield → Results instead of cutting.
 * It never tilts or reacts to the cursor while being read.
 */
export function DocumentSheet({
  children,
  className,
  label,
  shared = true,
}: {
  children: ReactNode;
  className?: string;
  /** Accessible name of the region, for example "Sample tenancy agreement". */
  label: string;
  /** Set false for decorative copies that must not take part in the shared transition. */
  shared?: boolean;
}) {
  return (
    <motion.section
      {...(shared ? { layoutId: DOCUMENT_SHEET_ID } : {})}
      transition={{ layout: spring.gentle }}
      aria-label={label}
      className={cn(
        'relative rounded-sheet bg-paper text-ink shadow-paper',
        'font-serif text-doc [font-variant-numeric:lining-nums_tabular-nums]',
        className,
      )}
    >
      {/* layout on the child lets motion undo the parent's scale, so text never stretches while
          the sheet changes size between screens. */}
      <motion.div layout={shared ? 'position' : false} transition={{ layout: spring.gentle }}>
        {children}
      </motion.div>
    </motion.section>
  );
}
