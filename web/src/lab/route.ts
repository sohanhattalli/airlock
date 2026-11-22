import { InferenceSource } from 'firebase/ai';
import type { Route } from '../core/types';

/** Maps the SDK's inferenceSource ("on_device" / "in_cloud") to a Route, or null if absent or unknown. */
export function toRoute(source: string | undefined): Route | null {
  if (source === InferenceSource.ON_DEVICE) return 'ON_DEVICE';
  if (source === InferenceSource.IN_CLOUD) return 'IN_CLOUD';
  return null;
}
