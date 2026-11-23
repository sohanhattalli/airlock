// Step 3 end to end: detectors, on-device extraction, entity map. Raw text stays on this device.
import { detect } from './detectors';
import { extractDocument, type DocumentExtraction } from './entities';
import { buildEntityMap } from './entityMap';
import type { Gateway } from './gateway';
import type { EntityMap } from './types';

export interface ShieldResult {
  map: EntityMap;
  extraction: DocumentExtraction;
}

/** Builds the entity map; the shield is "full" only when on-device extraction succeeded for every chunk. */
export async function runShield(
  text: string,
  docId: string,
  gateway: Gateway,
  chunkChars: number,
): Promise<ShieldResult> {
  const source = text.normalize('NFC');
  const extraction = await extractDocument(source, docId, gateway, chunkChars);
  const map = buildEntityMap(
    docId,
    source,
    detect(source),
    extraction.hits,
    extraction.complete ? 'full' : 'basic',
  );
  return { map, extraction };
}
