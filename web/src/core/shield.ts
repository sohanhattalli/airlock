// Step 3 end to end: detectors, on-device extraction, entity map. Raw text stays on this device.
import { detect } from './detectors';
import {
  DEFAULT_MASK_PROMPT_VERSION,
  extractDocument,
  type DocumentExtraction,
  type ExtractionProgress,
  type MaskPromptVersion,
} from './entities';
import { buildEntityMap } from './entityMap';
import type { Gateway } from './gateway';
import type { EntityMap } from './types';

export interface ShieldResult {
  map: EntityMap;
  extraction: DocumentExtraction;
}

export interface ShieldOptions {
  promptVersion?: MaskPromptVersion;
  /** Called after each section finishes, in document order. */
  onProgress?: (p: ExtractionProgress) => void;
}

/**
 * Builds the entity map; the shield is "full" only when on-device extraction succeeded for every
 * chunk. From mask.v2 on, detector hits (including dates and amounts) are replaced before the model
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
  const map = buildEntityMap(
    docId,
    source,
    hits,
    extraction.hits,
    extraction.complete ? 'full' : 'basic',
  );
  return { map, extraction };
}
