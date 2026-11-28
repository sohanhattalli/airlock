// Step 3 end to end: detectors, on-device extraction, entity map. Raw text stays on this device.
import { detect } from './detectors';
import {
  DEFAULT_MASK_PROMPT_VERSION,
  extractDocument,
  type DocumentExtraction,
  type ExtractionProgress,
  type MaskPromptVersion,
} from './entities';
import { buildEntityMap, keepPlaceholders } from './entityMap';
import type { Gateway } from './gateway';
import { findNameCandidates, type NameCandidate } from './nameCandidates';
import { confirmNames } from './nameCheck';
import type { EntityMap } from './types';

export interface NameNet {
  /** Capitalised sequences that were not masked after extraction. */
  candidates: NameCandidate[];
  /** Confirmed by the on-device model and masked as PERSON. */
  confirmed: NameCandidate[];
  /**
   * Not confirmed. Basic shield: masked by default as PERSON (suspected) and listed to check. Full
   * shield: the on-device model said no, so they are listed as possible names, not masked.
   */
  possible: NameCandidate[];
  errors: unknown[];
}

export interface ShieldResult {
  map: EntityMap;
  extraction: DocumentExtraction;
  nameNet: NameNet;
}

export interface ShieldOptions {
  promptVersion?: MaskPromptVersion;
  /** Called after each section finishes, in document order. */
  onProgress?: (p: ExtractionProgress) => void;
  /** Called after each name candidate is checked. */
  onNameCheck?: (done: number, total: number) => void;
  /** Default true. False skips the missed-name safety net (for comparison in the lab). */
  nameNet?: boolean;
}

/**
 * Builds the entity map; the shield is "full" only when on-device extraction succeeded for every
 * chunk. Afterwards, capitalised sequences that are still visible are checked on-device: confirmed
 * names are masked as PERSON, the rest are returned as possible names for the Shield screen. From mask.v2 on, detector hits (including dates and amounts) are replaced before the model
 * sees each chunk, so it only has to find names, organisations, addresses and other identifiers.
 */
export async function runShield(
  text: string,
  docId: string,
  gateway: Gateway,
  chunkChars: number,
  options: ShieldOptions = {},
): Promise<ShieldResult> {
  const source = text.normalize('NFC');
  const version = options.promptVersion ?? DEFAULT_MASK_PROMPT_VERSION;
  const hits = detect(source);
  const detectorMap = buildEntityMap(docId, source, hits, [], 'basic');
  const premask =
    version !== 'mask.v1'
      ? { ...detectorMap, entities: detectorMap.entities.map((e) => ({ ...e, enabled: true })) }
      : undefined;
  const extraction = await extractDocument(source, docId, gateway, chunkChars, {
    promptVersion: version,
    ...(premask ? { premask } : {}),
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
  });
  const shieldLevel = extraction.complete ? 'full' : 'basic';
  const firstMap = buildEntityMap(docId, source, hits, extraction.hits, shieldLevel);

  // Missed-name safety net: capitalised sequences still visible are checked on-device.
  const nameNet: NameNet = { candidates: [], confirmed: [], possible: [], errors: [] };
  if (options.nameNet === false) return { map: firstMap, extraction, nameNet };
  nameNet.candidates = findNameCandidates(source, firstMap);
  if (nameNet.candidates.length === 0) return { map: firstMap, extraction, nameNet };
  const outcome = await confirmNames(nameNet.candidates, docId, gateway, options.onNameCheck);
  Object.assign(nameNet, outcome);
  // Confirmed names are masked as PERSON. In a Basic shield no model checked the possible names,
  // so they are masked too by default (marked suspected) and the person can unmask a false
  // positive. In a Full shield the on-device model's yes or no decides, as measured.
  const maskPossible = shieldLevel === 'basic';
  const nameHits = [...outcome.confirmed, ...(maskPossible ? outcome.possible : [])].map((c) => ({
    text: c.text,
    type: 'PERSON' as const,
  }));
  const suspected = new Set(maskPossible ? outcome.possible.map((c) => c.text) : []);
  // Names the safety net adds are numbered after the existing ones, so chips shown while masking
  // keep their numbers.
  const built = keepPlaceholders(
    firstMap,
    buildEntityMap(docId, source, hits, [...extraction.hits, ...nameHits], shieldLevel),
  );
  const map = {
    ...built,
    entities: built.entities.map((e) =>
      suspected.has(e.value) && !firstMap.entities.some((f) => f.value === e.value)
        ? { ...e, suspected: true }
        : e,
    ),
  };
  return { map, extraction, nameNet };
}
