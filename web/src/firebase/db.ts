import './appCheck';
import { getFirestore } from 'firebase/firestore';
import { app } from './app';

/** The Firestore instance. Nothing reads or writes yet (docs/SPEC.md section 5). */
export const db = getFirestore(app);
