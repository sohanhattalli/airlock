import { InferenceMode } from 'firebase/ai';
import { describe, expect, it, vi } from 'vitest';
import type { Gateway, RunRequest, RunResult } from '../../core/gateway';
import { withBusySignal } from './busyGateway';
import { isInferenceBusy, setSimulatedInference, subscribeInferenceBusy } from './inferenceBusy';

const result: RunResult = { text: 'ok', route: 'ON_DEVICE', ms: 1 };

function fakeGateway(seen: boolean[]): Gateway {
  const record = async () => {
    seen.push(isInferenceBusy());
    return result;
  };
  return {
    runModel: vi.fn(record),
    runDiagnostic: vi.fn(record),
    recordEvent: vi.fn(),
    prepareDeviceModel: vi.fn(async () => {
      seen.push(isInferenceBusy());
    }),
    deviceModelStatus: vi.fn(async () => ({
      ok: true as const,
      availability: 'available' as const,
    })),
    ondeviceBudget: () => 6000,
    startChat: vi.fn(),
  } as unknown as Gateway;
}

const req = (step: RunRequest['step']) => ({ step }) as RunRequest;

describe('withBusySignal', () => {
  it('holds the signal during on-device steps and releases it after', async () => {
    const seen: boolean[] = [];
    const g = withBusySignal(fakeGateway(seen));
    await g.runModel(req('mask'));
    await g.runModel(req('quickRead'));
    await g.runModel(req('liteReview'));
    await g.prepareDeviceModel();
    expect(seen).toEqual([true, true, true, true]);
    expect(isInferenceBusy()).toBe(false);
  });

  it('leaves cloud-only steps alone', async () => {
    const seen: boolean[] = [];
    const g = withBusySignal(fakeGateway(seen));
    await g.runModel(req('deepReview'));
    await g.runModel(req('chat'));
    await g.runDiagnostic({ mode: InferenceMode.ONLY_IN_CLOUD, prompt: 'x' });
    expect(seen).toEqual([false, false, false]);
  });

  it('releases the signal when the call fails', async () => {
    const g = withBusySignal({
      ...fakeGateway([]),
      runModel: async () => {
        throw new Error('boom');
      },
    });
    await expect(g.runModel(req('mask'))).rejects.toThrow('boom');
    expect(isInferenceBusy()).toBe(false);
  });

  it('notifies subscribers and honours the lab simulation', () => {
    const calls: boolean[] = [];
    const off = subscribeInferenceBusy(() => calls.push(isInferenceBusy()));
    setSimulatedInference(true);
    setSimulatedInference(false);
    off();
    expect(calls).toEqual([true, false]);
  });
});
