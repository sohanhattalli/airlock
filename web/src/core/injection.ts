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

/** True when the flag quotes or describes an instruction aimed at AI or review software. */
export function isInjectionFlag(flag: Pick<Flag, 'clauseQuote' | 'why'>): boolean {
  return QUOTE.test(flag.clauseQuote) || WHY.test(flag.why);
}
