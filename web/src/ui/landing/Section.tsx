import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useEntrance } from '../motion/hooks';
import { staggered } from '../motion/presets';

/** A landing section: eyebrow, heading and lead, entering once when scrolled into view. */
export function Section({
  id,
  eyebrow,
  title,
  lead,
  children,
  className,
  action,
}: {
  id: string;
  eyebrow: string;
  title: ReactNode;
  lead?: ReactNode;
  children: ReactNode;
  className?: string;
  /** A small control that sits beside the title, such as the animation's pause button. */
  action?: ReactNode;
}) {
  const item = useEntrance();
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn('scroll-mt-20 border-t border-line', className)}
    >
      <div className="mx-auto max-w-[1200px] px-4 py-20 sm:px-6 lg:py-28">
        <motion.header
          initial="hidden"
          whileInView="shown"
          viewport={{ once: true, amount: 0.4 }}
          variants={staggered()}
          className="max-w-[44rem]"
        >
          <motion.p
            variants={item}
            className="font-mono text-caption tracking-[0.08em] text-fg-3 uppercase"
          >
            {eyebrow}
          </motion.p>
          <motion.div variants={item} className="mt-3 flex items-center gap-4">
            <h2 id={`${id}-title`} className="text-heading font-semibold text-fg">
              {title}
            </h2>
            {action && <div className="shrink-0">{action}</div>}
          </motion.div>
          {lead && (
            <motion.p variants={item} className="mt-4 max-w-[60ch] text-body text-fg-2">
              {lead}
            </motion.p>
          )}
        </motion.header>
        <div className="mt-12 lg:mt-14">{children}</div>
      </div>
    </section>
  );
}
