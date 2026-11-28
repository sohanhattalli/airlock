// Loads every Firebase service in a fixed order. App Check first, through appCheck.ts imports.
import { SDK_VERSION } from 'firebase/app';
import { app } from './app';
import { appCheck, recaptchaKeyConfigured } from './appCheck';
import { ai } from './ai';
import { auth, currentUid, resetAnonymousUser, uidReady } from './auth';
import { db } from './db';
import * as config from './config';
import { createCloudStore } from '../core/cloudStore';
import { createGateway } from '../core/gateway';
import { createLedger } from '../core/ledger';
import { storageSkips } from '../core/modelSkips';
import { withBusySignal } from '../ui/motion/busyGateway';
import { archiveOver } from '../ui/session/archive';
import { localStore } from '../ui/session/local';

// The ledger persists into the local store's "ledgers" object store (this device only).
const ledger = createLedger(localStore.ledgerStore());

/** Finished reviews in Firestore, masked and leak-scanned, under the anonymous user. */
const reviews = archiveOver(createCloudStore(db), { uid: currentUid, reset: resetAnonymousUser });

/**
 * The one gateway instance; every model call in the app goes through it. Wrapped so on-device work
 * raises the UI's inference busy signal (heavy visual effects pause while Gemini Nano runs).
 */
const gateway = withBusySignal(
  createGateway({
    ai,
    ledger,
    // Deep models that hit their per-day quota are remembered in this browser until the reset.
    skips: storageSkips(typeof localStorage === 'undefined' ? null : localStorage),
    config: {
      cloudEnabled: config.isCloudEnabled,
      cloudModelFast: config.getCloudModelFast,
      deepModels: config.getDeepModels,
      deepThinking: config.getDeepThinking,
      deepTimeoutMs: () => config.getDeepTimeoutS() * 1000,
      ondeviceMaxInputTokens: config.getOndeviceMaxInputTokens,
    },
  }),
);

/** All started Firebase services; importing this module starts them. */
export const services = {
  app,
  appCheck,
  recaptchaKeyConfigured,
  ai,
  gateway,
  ledger,
  auth,
  uidReady,
  db,
  local: localStore,
  reviews,
  config,
  sdkVersion: SDK_VERSION,
};

export type FirebaseServices = typeof services;
