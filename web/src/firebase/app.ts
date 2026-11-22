import { initializeApp } from 'firebase/app';
import { readFirebaseConfig } from './env';

/** The Firebase app. Importing this throws MissingConfigError if web/.env.local is incomplete. */
export const app = initializeApp(readFirebaseConfig(import.meta.env));
