import { WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCalm } from '../motion/hooks';
import { fade, spring } from '../motion/presets';
import { useOnline } from './useOnline';

/**
 * Slides in under the top bar while the browser is offline. It overlays the page (fixed), so
 * appearing never shifts the layout.
 */
export function OfflineBanner({ forceOffline = false }: { forceOffline?: boolean }) {
  const online = useOnline();
  const calm = useCalm();
  const show = forceOffline || !online;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-16 z-40 flex justify-center px-4"
      role="status"
    >
      <AnimatePresence>
        {show && (
          <motion.div
            initial={calm ? { opacity: 0 } : { opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0, transition: calm ? fade.reduced : spring.gentle }}
            exit={{ opacity: 0, y: calm ? 0 : -8, transition: calm ? fade.reduced : fade.out }}
            className="surface-overlay pointer-events-auto flex items-center gap-2.5 rounded-full py-2 pr-4 pl-3 text-caption text-fg"
          >
            <WifiOff className="size-4 text-sev-medium" aria-hidden="true" />
            You are offline. Masking and the quick read still work.
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
