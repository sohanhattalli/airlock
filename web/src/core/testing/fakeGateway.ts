// Test helper: a real gateway whose model is scripted. Records every prompt it receives.
import { InferenceSource, type Content, type HybridParams } from 'firebase/ai';
import { createGateway, type GatewayConfig, type ModelLike } from '../gateway';
import { createLedger } from '../ledger';

export type PromptKind =
  'mask' | 'nameCheck' | 'quickRead' | 'deepReview' | 'liteReview' | 'chat' | 'other';

/** Identifies a prompt by its opening line. */
export function promptKind(prompt: string): PromptKind {
  if (prompt.startsWith('You extract identifying details')) return 'mask';
  if (prompt.startsWith('Decide whether a piece of text from a contract is the name of a person'))
    return 'nameCheck';
  if (prompt.startsWith('You are reading one section of a contract')) return 'quickRead';
  if (prompt.startsWith('You help a person understand a contract before')) return 'deepReview';
  if (prompt.startsWith('You help a person understand one section')) return 'liteReview';
  if (prompt.startsWith('Question from the person')) return 'chat';
  return 'other';
}

export type Reply =
  { text: string; source?: string; finishReason?: string; thoughtsTokens?: number } | Error;

/** The response shape the SDK returns, including finishReason and usage when given. */
function asResponse(r: Exclude<Reply, Error>) {
  return {
    text: () => r.text,
    inferenceSource: r.source ?? IN_CLOUD,
    ...(r.finishReason ? { candidates: [{ finishReason: r.finishReason }] } : {}),
    ...(r.thoughtsTokens !== undefined
      ? {
          usageMetadata: {
            promptTokenCount: 100,
            candidatesTokenCount: 50,
            thoughtsTokenCount: r.thoughtsTokens,
          },
        }
      : {}),
  };
}
export type Responder = (prompt: string, kind: PromptKind) => Reply | Promise<Reply>;

export const ON_DEVICE = InferenceSource.ON_DEVICE;
export const IN_CLOUD = InferenceSource.IN_CLOUD;

/** A gateway over a scripted model, with the ledger, prompts, model params and chat histories exposed. */
export function fakeGateway(responder: Responder, config: Partial<GatewayConfig> = {}) {
  const ledger = createLedger();
  const prompts: { kind: PromptKind; prompt: string }[] = [];
  const created: HybridParams[] = [];
  const chatHistories: Content[][] = [];
  /** The abort signal passed with each chat message, in order. */
  const chatSignals: (AbortSignal | undefined)[] = [];
  const answer = async (prompt: string) => {
    const kind = promptKind(prompt);
    prompts.push({ kind, prompt });
    const r = await responder(prompt, kind);
    if (r instanceof Error) throw r;
    return r;
  };
  const createModel = (params: HybridParams): ModelLike => {
    created.push(params);
    return {
      generateContent: async (prompt: string, options?: { signal?: AbortSignal }) => {
        // Honour the abort signal the way the SDK does: reject with an AbortError.
        const aborted = new Promise<never>((_, reject) => {
          options?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })),
          );
        });
        const r = await Promise.race([answer(prompt), aborted]);
        return { response: asResponse(r) };
      },
      initializeDeviceModel: async () => {},
      startChat: ({ history }) => {
        chatHistories.push(history);
        return {
          sendMessageStream: async (message: string, options?: { signal?: AbortSignal }) => {
            chatSignals.push(options?.signal);
            const aborted = new Promise<never>((_, reject) => {
              options?.signal?.addEventListener('abort', () =>
                reject(
                  Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }),
                ),
              );
            });
            const r = await Promise.race([answer(message), aborted]);
            const half = Math.ceil(r.text.length / 2);
            async function* stream() {
              yield { text: () => r.text.slice(0, half) };
              yield { text: () => r.text.slice(half) };
            }
            return {
              stream: stream(),
              response: Promise.resolve(asResponse(r)),
            };
          },
        };
      },
    };
  };
  const gateway = createGateway({
    config: {
      cloudEnabled: () => true,
      cloudModelFast: () => 'gemini-3.5-flash-lite',
      cloudModelDeep: () => 'gemini-4-hydrogen',
      ondeviceMaxInputTokens: () => 6000,
      ...config,
    },
    ledger,
    createModel,
    sleep: async () => {},
  });
  return { gateway, ledger, prompts, created, chatHistories, chatSignals };
}
