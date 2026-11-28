import { initializeApp } from 'firebase/app';
import { readFirebaseConfig } from './env';
import { publicEnv } from './viteEnv';

/** The Firebase app. Importing this throws MissingConfigError if web/.env.local is incomplete. */
export const app = initializeApp(readFirebaseConfig(publicEnv));
