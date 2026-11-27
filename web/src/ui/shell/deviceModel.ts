// The on-device model's status for the top bar pill. Availability is read with the read-only
// core/deviceStatus (no Firebase needed); the download goes through the gateway.
import { useSyncExternalStore } from 'react';
import type { Gateway } from '../../core/gateway';
import { readDeviceStatus } from '../../core/deviceStatus';

export type DevicePhase = 'checking' | 'ready' | 'downloadable' | 'downloading' | 'unavailable';

export interface DeviceModelState {
  phase: DevicePhase;
  /** 0–1 while a download this tab started is running; null when unknown. */
  progress: number | null;
  /** Set when a download this tab started failed. */
  error: string | null;
}

/**
 * The landing page's two labels (design review 5A): never "Unavailable" on the landing page; the
 * detailed model status lives inside the app.
 */
export function landingLabel(phase: DevicePhase): { long: string; short: string } {
  return phase === 'ready'
    ? { long: 'On-device ready', short: 'On-device ready' }
    : { long: 'Full shield needs Chrome', short: 'Needs Chrome' };
}

let state: DeviceModelState = { phase: 'checking', progress: null, error: null };
const listeners = new Set<() => void>();
let started = false;

const set = (next: Partial<DeviceModelState>) => {
  state = { ...state, ...next };
  for (const l of listeners) l();
};

/** Re-reads availability from Chrome; never throws. */
export async function refreshDeviceModel(): Promise<void> {
  if (state.phase === 'downloading' && state.progress !== null) return;
  const s = await readDeviceStatus();
  if (!s.ok) return set({ phase: 'unavailable' });
  const phase: DevicePhase =
    s.availability === 'available'
      ? 'ready'
      : s.availability === 'downloadable'
        ? 'downloadable'
        : s.availability === 'downloading'
          ? 'downloading'
          : 'unavailable';
  set({ phase });
}

/** Downloads the on-device model through the gateway; call only from a click. */
export async function downloadDeviceModel(gateway: Gateway): Promise<void> {
  set({ phase: 'downloading', progress: 0, error: null });
  try {
    await gateway.prepareDeviceModel((fraction) => set({ progress: fraction }));
    set({ progress: null });
    await refreshDeviceModel();
  } catch (e) {
    set({ progress: null, error: e instanceof Error ? e.message : String(e) });
    await refreshDeviceModel();
  }
}

/** The pill's state. The first subscriber triggers the first availability read. */
export function useDeviceModel(): DeviceModelState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      if (!started) {
        started = true;
        void refreshDeviceModel();
      }
      return () => listeners.delete(cb);
    },
    () => state,
    () => state,
  );
}
