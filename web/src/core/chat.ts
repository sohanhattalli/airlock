// Follow-up chat (docs/SPEC.md step 6): ONLY_IN_CLOUD, masked both ways, limited turns.
import type { Gateway, GatewayChat } from './gateway';
import { mask } from './mask';
import { fillTemplate, getPrompt } from './prompts';
import type { DeepReview, EntityMap } from './types';
import { unmask } from './unmask';

/** The chat has used every allowed turn. */
export class ChatLimitError extends Error {
  constructor(max: number) {
    super(`This chat has reached its limit of ${max} questions.`);
    this.name = 'ChatLimitError';
  }
}

/** The device is offline; chat needs the cloud. */
export class ChatOfflineError extends Error {
  constructor() {
    super('Chat needs an internet connection. Your review is still available on this device.');
    this.name = 'ChatOfflineError';
  }
}

const CONTEXT_REPLY =
  'I have read the contract and the review. I will answer questions about this contract only, following my rules.';

export interface ChatAnswer {
  /** The question as sent (masked). */
  maskedQuestion: string;
  /** The reply as received (masked). */
  maskedReply: string;
  /** The reply with original details restored, for display on this device only. */
  reply: string;
}

export interface ReviewChat {
  /** Masks the question, sends it, and returns the reply; onDelta receives the unmasked reply so far. */
  ask(question: string, onDelta?: (replySoFar: string) => void): Promise<ChatAnswer>;
  turnsUsed(): number;
}

/** The review fields the chat may see: no routes or verification flags. */
function reviewForChat(r: DeepReview) {
  return {
    summary: r.summary,
    flags: r.flags.map((f) => ({
      clauseQuote: f.clauseQuote,
      severity: f.severity,
      why: f.why,
      askBeforeSigning: f.askBeforeSigning,
    })),
    missingClauses: r.missingClauses,
    negotiationPoints: r.negotiationPoints,
  };
}

/** Creates a chat for one review. Nothing is sent until the first question. */
export function createReviewChat(
  docId: string,
  maskedText: string,
  review: DeepReview,
  entityMap: EntityMap,
  gateway: Gateway,
  options: { promptVersion: string; maxTurns: number; online: () => boolean },
): ReviewChat {
  let session: GatewayChat | null = null;
  let turns = 0;
  const v = options.promptVersion;

  return {
    async ask(question, onDelta) {
      if (turns >= options.maxTurns) throw new ChatLimitError(options.maxTurns);
      if (!options.online()) throw new ChatOfflineError();
      session ??= gateway.startChat({
        docId,
        entityMap,
        promptVersion: `chat.${v}`,
        systemInstruction: getPrompt('chatSystem', v).text,
        context: fillTemplate(getPrompt('chatContext', v).text, {
          maskedDocument: maskedText,
          deepReview: JSON.stringify(reviewForChat(review)),
        }),
        contextReply: CONTEXT_REPLY,
      });
      // The person may type a real name: mask it with the same map before anything is sent.
      const maskedQuestion = mask(question, entityMap);
      const prompt = fillTemplate(getPrompt('chatMessage', v).text, { message: maskedQuestion });
      const res = await session.send(
        prompt,
        onDelta ? (soFar) => onDelta(unmask(soFar, entityMap)) : undefined,
      );
      turns++;
      return { maskedQuestion, maskedReply: res.text, reply: unmask(res.text, entityMap) };
    },
    turnsUsed: () => turns,
  };
}
