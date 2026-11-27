// The product screens' code, loaded on demand. Opening the Start screen preloads the rest, so the
// flow keeps working if the network drops after that (masking and the lite review are on-device).

/** Loads the Start screen's code. */
export const loadStart = () => import('./StartScreen');
/** Loads the Shield screen's code. */
export const loadShield = () => import('./ShieldScreen');
/** Loads the Results screen's code. */
export const loadReview = () => import('./ReviewScreen');
/** Loads the History screen's code. */
export const loadHistory = () => import('./HistoryScreen');

let started = false;

/** Starts loading every product screen once; failures are left for the route to report. */
export function preloadScreens(): void {
  if (started) return;
  started = true;
  for (const load of [loadShield, loadReview, loadHistory]) load().catch(() => (started = false));
}
