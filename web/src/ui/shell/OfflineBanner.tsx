import { WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCalm } from '../motion/hooks';
import { fade, spring } from '../motion/presets';
import { useOnline } from './useOnline';

/**
 * A full-width strip at the top of the page while the browser is offline. It sits in the page
 * flow under the top bar, so it never covers a screen's own sticky header.
 */
export function OfflineBanner({ forceOffline = false }: { forceOffline?: boolean }) {
  const online = useOnline();
  const calm = useCalm();
  const show = forceOffline || !online;
  return (
    <div role="status">
      <AnimatePresence initial={false}>
        {show && (
          <motion.div
            initial={{ opacity: 0, height: calm ? 'auto' : 0 }}
            animate={{
              opacity: 1,
              height: 'auto',
              transition: calm ? fade.reduced : spring.gentle,
            }}
            exit={{
              opacity: 0,
              height: calm ? 'auto' : 0,
              transition: calm ? fade.reduced : fade.out,
            }}
            className="overflow-hidden border-b border-line bg-raised"
          >
            <p className="mx-auto flex max-w-[1200px] items-center justify-center gap-2.5 px-4 py-2 text-caption text-fg sm:px-6">
              <WifiOff className="size-4 shrink-0 text-sev-medium" aria-hidden="true" />
              You are offline. Masking and the quick read still work on this device.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
