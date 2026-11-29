import './appCheck';
import { getFirestore } from 'firebase/firestore';
import { app } from './app';

/** The Firestore instance: History reads and writes masked reviews only (core/cloudStore.ts, docs/SPEC.md section 5). */
export const db = getFirestore(app);
