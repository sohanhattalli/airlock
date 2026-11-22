// Loads every Firebase service in a fixed order. App Check first, through appCheck.ts imports.
import { SDK_VERSION } from 'firebase/app';
import { app } from './app';
import { appCheck, recaptchaKeyConfigured } from './appCheck';
import { ai } from './ai';
import { auth, uidReady } from './auth';
import { db } from './db';
import * as config from './config';

/** All started Firebase services; importing this module starts them. */
export const services = {
  app,
  appCheck,
  recaptchaKeyConfigured,
  ai,
  auth,
  uidReady,
  db,
  config,
  sdkVersion: SDK_VERSION,
};

export type FirebaseServices = typeof services;
