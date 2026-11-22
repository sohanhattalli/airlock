import './appCheck';
import { getAI, GoogleAIBackend } from 'firebase/ai';
import { app } from './app';

/**
 * The Firebase AI Logic service on the Gemini Developer API. Uses limited-use App Check tokens,
 * which the AI Logic App Check page recommends so replay protection can be enforced.
 * Model instances are created only in the gateway (AGENTS.md R4b).
 */
export const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
