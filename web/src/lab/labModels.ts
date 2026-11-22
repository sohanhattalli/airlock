// TEMPORARY (prompt 2 only): the lab creates models here. This code moves into
// web/src/core/gateway.ts in prompt 3, and this file is deleted (AGENTS.md R4b).
import {
  getGenerativeModel,
  InferenceMode,
  Schema,
  type AI,
  type GenerativeModel,
  type LanguageModelExpected,
} from 'firebase/ai';

export const MODES = [
  InferenceMode.PREFER_ON_DEVICE,
  InferenceMode.ONLY_ON_DEVICE,
  InferenceMode.PREFER_IN_CLOUD,
  InferenceMode.ONLY_IN_CLOUD,
] as const;

export type Mode = (typeof MODES)[number];

/** Human-readable name for an InferenceMode value, matching the SDK constant name. */
export function modeName(mode: Mode): string {
  return Object.entries(InferenceMode).find(([, v]) => v === mode)?.[0] ?? mode;
}

const ENGLISH_TEXT: LanguageModelExpected[] = [{ type: 'text', languages: ['en'] }];

// Explicit settings (AGENTS.md R11). temperature is not set: the installed SDK marks it deprecated
// and says Gemini 3.x and later models ignore it, and on-device create options have no temperature.
const MAX_OUTPUT_TOKENS = 512;

/** A plain-text model for one inference mode; one instance per mode because config is fixed per instance. */
export function createTextModel(ai: AI, mode: Mode, cloudModel: string): GenerativeModel {
  return getGenerativeModel(ai, {
    mode,
    inCloudParams: { model: cloudModel, generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS } },
    onDeviceParams: {
      createOptions: { expectedInputs: ENGLISH_TEXT, expectedOutputs: ENGLISH_TEXT },
    },
  });
}

/** Schema for the structured-output diagnostic: { people: string[], organisations: string[] }. */
export const peopleOrgsSchema = Schema.object({
  properties: {
    people: Schema.array({ items: Schema.string() }),
    organisations: Schema.array({ items: Schema.string() }),
  },
});

/** A JSON model constrained by peopleOrgsSchema on both routes. */
export function createStructuredModel(ai: AI, mode: Mode, cloudModel: string): GenerativeModel {
  return getGenerativeModel(ai, {
    mode,
    inCloudParams: {
      model: cloudModel,
      generationConfig: {
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        responseMimeType: 'application/json',
        responseSchema: peopleOrgsSchema,
      },
    },
    onDeviceParams: {
      createOptions: { expectedInputs: ENGLISH_TEXT, expectedOutputs: ENGLISH_TEXT },
      promptOptions: { responseConstraint: peopleOrgsSchema },
    },
  });
}
