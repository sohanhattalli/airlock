// Versioned prompt files from /shared/prompts, and safe template filling (AGENTS.md R10, R11).
const FILES = import.meta.glob<string>('@shared/prompts/*.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const BY_ID = new Map(
  Object.entries(FILES).map(([path, text]) => [
    path.slice(path.lastIndexOf('/') + 1).replace(/\.txt$/, ''),
    text,
  ]),
);

export type PromptName =
  'quickRead' | 'deepReview' | 'liteReview' | 'chatSystem' | 'chatContext' | 'chatMessage';

/** Thrown when prompt_version names a file that does not exist. */
export class PromptNotFoundError extends Error {
  constructor(id: string) {
    super(`Prompt file shared/prompts/${id}.txt does not exist. Check the prompt_version setting.`);
    this.name = 'PromptNotFoundError';
  }
}

/** Every prompt id available, for example "quickRead.v1". */
export function promptIds(): string[] {
  return [...BY_ID.keys()].sort();
}

/** Returns the prompt text and its id ("deepReview.v1"); throws PromptNotFoundError if missing. */
export function getPrompt(name: PromptName, version: string): { id: string; text: string } {
  const id = `${name}.${version}`;
  const text = BY_ID.get(id);
  if (text === undefined) throw new PromptNotFoundError(id);
  return { id, text };
}

/** Breaks up <<< and >>> so data can never close or open a data block early. */
export function neutraliseDelimiters(value: string): string {
  return value.replace(/<<</g, '< < <').replace(/>>>/g, '> > >');
}

/**
 * Fills {{key}} tokens. Every value is data: its delimiters are broken up. Throws if the template
 * lacks a token for a value, or if a token is left unfilled.
 */
export function fillTemplate(template: string, values: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(values)) {
    const token = `{{${key}}}`;
    if (!out.includes(token)) throw new Error(`Template has no ${token} token.`);
    out = out.split(token).join(neutraliseDelimiters(value));
  }
  const left = /\{\{\w+\}\}/.exec(out);
  if (left) throw new Error(`Template token ${left[0]} was not filled.`);
  return out;
}
