// The only file allowed to touch Chrome's LanguageModel API (AGENTS.md R1 exception).
// Read-only: it calls availability() for status display and nothing else. ESLint blocks any
// other LanguageModel member here and any LanguageModel access elsewhere.

/** The availability values Chrome documents, plus "unsupported" when the API does not exist. */
export type DeviceAvailability =
  'unavailable' | 'downloadable' | 'downloading' | 'available' | 'unsupported';

export type DeviceStatus =
  { ok: true; availability: DeviceAvailability } | { ok: false; error: unknown };

interface Expected {
  type: 'text';
  languages: string[];
}

interface AvailabilityOnly {
  availability(options?: {
    expectedInputs?: Expected[];
    expectedOutputs?: Expected[];
  }): Promise<string>;
}

const KNOWN: readonly string[] = ['unavailable', 'downloadable', 'downloading', 'available'];

// Matches the onDeviceParams.createOptions Airlock uses: English text in, English text out.
const ENGLISH_TEXT: Expected[] = [{ type: 'text', languages: ['en'] }];

/**
 * Reads on-device model availability without creating a session or prompting; never throws.
 * Pass `scope` only in tests; it defaults to globalThis.
 */
export async function readDeviceStatus(scope: object = globalThis): Promise<DeviceStatus> {
  const api = (scope as { LanguageModel?: Partial<AvailabilityOnly> }).LanguageModel;
  if (typeof api?.availability !== 'function') return { ok: true, availability: 'unsupported' };
  try {
    const value = await api.availability({
      expectedInputs: ENGLISH_TEXT,
      expectedOutputs: ENGLISH_TEXT,
    });
    if (!KNOWN.includes(value)) {
      return {
        ok: false,
        error: new Error(`Unexpected LanguageModel.availability() value: ${value}`),
      };
    }
    return { ok: true, availability: value as DeviceAvailability };
  } catch (error) {
    return { ok: false, error };
  }
}
