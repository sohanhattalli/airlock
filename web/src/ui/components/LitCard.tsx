import { motion, useMotionValue, useSpring } from 'motion/react';
import type { PointerEvent, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useCalm } from '../motion/hooks';
import { MAX_TILT_DEG } from '../motion/presets';
import { useTheme } from '../shell/theme';
import SpotlightCard from '../vendor/reactbits/SpotlightCard';

const TILT_SPRING = { stiffness: 220, damping: 24, mass: 0.6 };

/**
 * A raised card that gains light under the cursor (SpotlightCard) and tilts at most 4 degrees
 * toward it. Tilt is off for touch and under reduced motion. Transform only: no layout changes.
 */
export function LitCard({ children, className }: { children: ReactNode; className?: string }) {
  const calm = useCalm();
  const theme = useTheme();
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const rotateX = useSpring(rx, TILT_SPRING);
  const rotateY = useSpring(ry, TILT_SPRING);

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (calm || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    rx.set(-py * 2 * MAX_TILT_DEG);
    ry.set(px * 2 * MAX_TILT_DEG);
  };
  const reset = () => {
    rx.set(0);
    ry.set(0);
  };

  return (
    <motion.div
      className="h-full [perspective:1200px]"
      onPointerMove={onMove}
      onPointerLeave={reset}
    >
      <motion.div className="h-full" style={calm ? {} : { rotateX, rotateY }}>
        <SpotlightCard
          className={cn('h-full rounded-card', className)}
          theme={theme}
          spotlightColor="var(--spot)"
          intensity={0.09}
          borderGlow={0.5}
          spotlightSize={320}
          proximity={40}
          flare={false}
        >
          {children}
        </SpotlightCard>
      </motion.div>
    </motion.div>
  );
}
