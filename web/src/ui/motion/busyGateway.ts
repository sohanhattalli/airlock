// Wraps the one gateway so every call that can use the on-device model holds the inference busy
// signal for its whole duration. A pure decorator: it changes no request, result or error.
import { InferenceMode } from 'firebase/ai';
import type { Gateway } from '../../core/gateway';
import type { Step } from '../../core/types';
import { whileInferring } from './inferenceBusy';

/** Steps that never touch the device model (their mode is ONLY_IN_CLOUD). */
const CLOUD_ONLY: ReadonlySet<Step> = new Set<Step>(['deepReview', 'chat']);

/** True when a pipeline step may run on the device model and should pause heavy effects. */
export function mayUseDevice(step: Step): boolean {
  return !CLOUD_ONLY.has(step);
}

/** Returns a gateway that behaves identically but raises the busy signal around on-device work. */
export function withBusySignal(gateway: Gateway): Gateway {
  return {
    ...gateway,
    runModel: (req) =>
      mayUseDevice(req.step) ? whileInferring(() => gateway.runModel(req)) : gateway.runModel(req),
    runDiagnostic: (req) =>
      req.mode === InferenceMode.ONLY_IN_CLOUD
        ? gateway.runDiagnostic(req)
        : whileInferring(() => gateway.runDiagnostic(req)),
    prepareDeviceModel: (onProgress) =>
      whileInferring(() => gateway.prepareDeviceModel(onProgress)),
  };
}
