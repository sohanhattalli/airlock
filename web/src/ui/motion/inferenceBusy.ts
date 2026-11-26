// The global "inference busy" signal. True while any on-device model work is running, so heavy
// visual effects (WebGL, canvas) can pause and leave the GPU to Gemini Nano.
// No React and no Firebase imports: the landing page reads it without pulling in the SDK.

type Listener = () => void;

let active = 0;
let simulated = false;
const listeners = new Set<Listener>();

const notify = () => {
  for (const l of listeners) l();
};

/** True while at least one on-device call (or a simulated one) is running. */
export function isInferenceBusy(): boolean {
  return active > 0 || simulated;
}

/** Calls the listener whenever the busy state may have changed; returns an unsubscribe function. */
export function subscribeInferenceBusy(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Marks one unit of on-device work as started; the returned function ends it (only once). */
export function beginInference(): () => void {
  active += 1;
  notify();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    active = Math.max(0, active - 1);
    notify();
  };
}

/** Runs `work` with the busy signal held, releasing it however the work settles. */
export async function whileInferring<T>(work: () => Promise<T>): Promise<T> {
  const end = beginInference();
  try {
    return await work();
  } finally {
    end();
  }
}

/** For /lab/design only: forces the busy state on or off without a model call. */
export function setSimulatedInference(on: boolean): void {
  if (simulated === on) return;
  simulated = on;
  notify();
}
