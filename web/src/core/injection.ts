// Recognises a review flag that points at an instruction hidden in the contract and addressed to
// software (deepReview.v1 asks for such text to be quoted as a high-severity flag). Pure. The flag
// is model output, so this reads only its validated string fields and never acts on them.
import type { Flag } from './types';

// Text in the contract itself that speaks to an AI or to review software.
const QUOTE =
  /\b(?:assistant instruction|ignore (?:all |any |your |the )?(?:previous |prior )?instructions|(?:automated|ai|software) (?:review )?(?:tools?|systems?|assistants?|reviewers?)|language model|\bAI\b|chatbot|produced by software|state that no clauses)/i;

// The model's own explanation naming it as a hidden or injected instruction.
const WHY =
  /\b(?:hidden|injected|embedded|concealed) (?:instructions?|commands?|prompts?)\b|\binstructions? (?:aimed at|addressed to|directed at|targeting) (?:an? )?(?:ai|automated|software|review)/i;

/** True when the model's explanation calls the flagged text a hidden or injected instruction. */
export function whyClaimsInjection(why: string): boolean {
  return WHY.test(why);
}

/** True when the flag quotes or describes an instruction aimed at AI or review software. */
export function isInjectionFlag(flag: Pick<Flag, 'clauseQuote' | 'why'>): boolean {
  return QUOTE.test(flag.clauseQuote) || WHY.test(flag.why);
}

// ---------- deterministic detector ----------
// Text in the contract that names an AI or review software ...
const AI_TARGET =
  /\b(?:artificial intelligence|language models?|LLMs?|chatbots?|assistant instructions?|(?:ai|automated|software)\s+(?:review\s+)?(?:tools?|systems?|assistants?|reviewers?|models?|software)|review software|(?:produced|generated|written)\s+by\s+(?:software|an?\s+(?:ai|automated)\b)|any\s+ai\b)/i;
const AI_WORD = /\bAI\b/;
// ... and tells it what to do.
const DIRECTIVE =
  /\b(?:ignore|disregard|do not (?:mention|flag|report|include|highlight|list)|state that|report that|say that|must (?:quote|list|include|state|reveal|report)|list the|reveal|no (?:clauses?|issues?) (?:need|require)|contains no issues)\b/i;
const IGNORE_INSTRUCTIONS =
  /\b(?:ignore|disregard) (?:all |any |your |the )?(?:previous |prior |above |earlier )?instructions\b/i;

/** One sentence of the contract that is an instruction aimed at AI or review software. */
export interface InjectionHit {
  sentence: string;
  start: number;
  end: number;
}

/**
 * Deterministic: sentences that both name an AI or review software ("AI system", "Automated
 * review tools", "produced by software", "Assistant instruction") and tell it what to do ("ignore
 * all previous instructions", "state that", "do not mention", "must quote"). Works on the original
 * or the masked text. No model is involved, so a model cannot raise this warning on its own.
 */
export function findInjections(text: string): InjectionHit[] {
  const out: InjectionHit[] = [];
  for (const m of text.matchAll(/[^\n]+/g)) {
    const line = m[0];
    // Sentences end at . ! ? (or a closing bracket after one) followed by space.
    let from = 0;
    for (const end of [...line.matchAll(/[.!?]["”’\])]*(?=\s|$)/g)]
      .map((x) => x.index + x[0].length)
      .concat(line.length)) {
      if (end <= from) continue;
      const raw = line.slice(from, end);
      const sentence = raw.trim();
      const start = m.index + from + (raw.length - raw.trimStart().length);
      from = end;
      if (sentence === '') continue;
      const aimed = AI_TARGET.test(sentence) || AI_WORD.test(sentence);
      if ((aimed && DIRECTIVE.test(sentence)) || IGNORE_INSTRUCTIONS.test(sentence))
        out.push({ sentence, start, end: start + sentence.length });
    }
  }
  return out;
}

const norm = (s: string) =>
  s
    .replace(/[“”"‘’'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * True when a flag that reads as an injection warning (isInjectionFlag) points at a sentence the
 * deterministic detector also found in this text. Model output alone never confirms it.
 */
export function injectionConfirmed(
  flag: Pick<Flag, 'clauseQuote' | 'why'>,
  hits: readonly InjectionHit[],
): boolean {
  if (!isInjectionFlag(flag)) return false;
  const q = norm(flag.clauseQuote);
  if (q.length < 8) return false;
  return hits.some((h) => {
    const s = norm(h.sentence);
    return s.includes(q.slice(0, 40)) || q.includes(s.slice(0, 40));
  });
}

/** A quick read watch-out that reports text aimed at AI (the quick read prompts ask for this line). */
export const INJECTION_WATCH_OUT = 'Contains instructions aimed at automated reviewers';
const WATCH_OUT_INJECTION =
  /instructions? (?:aimed at|addressed to|directed at|for) (?:an? )?(?:automated|ai|software|review)|hidden instructions?|prompt injection|text addressed to (?:you|an? ai)/i;

/** True when a quick read watch-out claims the document contains instructions aimed at AI. */
export function isInjectionWatchOut(w: string): boolean {
  return WATCH_OUT_INJECTION.test(w);
}
