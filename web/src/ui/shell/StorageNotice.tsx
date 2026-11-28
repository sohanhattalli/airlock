import { HardDrive } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { LOCAL_STORE_UNAVAILABLE_MESSAGE, type LocalStore } from '../../core/localStore';
import { localStore } from '../session/local';

/**
 * A full-width strip, styled like the offline banner, when this browser will not let Airlock
 * store anything on the device (IndexedDB blocked or missing). The app keeps working in memory.
 */
export function StorageNotice({ store = localStore }: { store?: LocalStore }) {
  const status = useSyncExternalStore(store.subscribe, store.status, () => 'unknown');
  useEffect(() => {
    void store.probe();
  }, [store]);
  if (status !== 'unavailable') return null;
  return (
    <div role="status" className="border-b border-line bg-raised">
      <p className="mx-auto flex max-w-[1200px] items-center justify-center gap-2.5 px-4 py-2 text-caption text-fg sm:px-6">
        <HardDrive className="size-4 shrink-0 text-sev-medium" aria-hidden="true" />
        {LOCAL_STORE_UNAVAILABLE_MESSAGE}
      </p>
    </div>
  );
}
