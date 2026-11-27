// Loads every Firebase service in a fixed order. App Check first, through appCheck.ts imports.
import { SDK_VERSION } from 'firebase/app';
import { app } from './app';
import { appCheck, recaptchaKeyConfigured } from './appCheck';
import { ai } from './ai';
import { auth, uidReady } from './auth';
import { db } from './db';
import * as config from './config';
import { createGateway } from '../core/gateway';
import { createLedger } from '../core/ledger';
import { idbLedgerStore } from '../core/ledgerStore';
import { storageSkips } from '../core/modelSkips';
import { withBusySignal } from '../ui/motion/busyGateway';

const ledger = createLedger(idbLedgerStore());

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
  config,
  sdkVersion: SDK_VERSION,
};

export type FirebaseServices = typeof services;
