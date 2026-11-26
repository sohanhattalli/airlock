// The airlock crossing's stages, shared by the component, the landing section and 5B's dialog.

/**
 * Where the round trip is. The landing page steps through these on a timer; the deep review
 * dialog (prompt 5B) will set them from the pipeline.
 */
export type CrossingStage =
  | 'masking' // the device is masking; no packet yet
  | 'prepared' // the masked packet waits on the device side
  | 'entering' // it moves into the chamber; the outer door is open
  | 'checking' // both doors shut; the leak check scans it
  | 'cleared' // no original value found; the inner door opens
  | 'sent' // the packet is in the cloud
  | 'reviewing' // the cloud model is working; the inner door is shut
  | 'answered' // the answer is ready in the cloud, still masked
  | 'returning' // the answer passes back through the chamber
  | 'home' // the answer is on the device, still masked
  | 'restored'; // the browser has put the real details back

/** Every stage in order, for steppers and tests. */
export const CROSSING_STAGES: readonly CrossingStage[] = [
  'masking',
  'prepared',
  'entering',
  'checking',
  'cleared',
  'sent',
  'reviewing',
  'answered',
  'returning',
  'home',
  'restored',
];
