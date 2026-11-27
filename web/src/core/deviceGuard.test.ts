// R4d: without Chrome's on-device API the SDK sends even ONLY_ON_DEVICE requests to the cloud, so
// the gateway must refuse them before any call.
import { InferenceMode, InferenceSource } from 'firebase/ai';
import { describe, expect, it, vi } from 'vitest';
import { buildEntityMap } from './entityMap';
import { createGateway, DeviceUnavailableError, type ModelLike } from './gateway';
import { createLedger } from './ledger';
import { runShield } from './shield';

function gatewayWithoutDeviceApi() {
  const ledger = createLedger();
  const generateContent = vi.fn(async () => ({
    response: { text: () => '{"entities":[]}', inferenceSource: InferenceSource.IN_CLOUD },
  }));
  const model: ModelLike = { generateContent, initializeDeviceModel: vi.fn(async () => {}) };
  const gateway = createGateway({
    config: {
      cloudEnabled: () => true,
      cloudModelFast: () => 'fast',
      deepModels: () => ['deep'],
      ondeviceMaxInputTokens: () => 6000,
    },
    ledger,
    createModel: () => model,
    hasDeviceApi: () => false,
  });
  return { gateway, ledger, generateContent };
}

const TEXT = 'Landlord: Priya Venkataraman, email priya@example.test, pays on 1 March 2028.';
const map = buildEntityMap('doc', TEXT, [], [], 'basic');

describe('on-device-only steps without the on-device API', () => {
  it('refuses the mask step before calling any model, and records it as blocked', async () => {
    const { gateway, ledger, generateContent } = gatewayWithoutDeviceApi();
    const err = await gateway
      .runModel({
        docId: 'doc',
        step: 'mask',
        prompt: `Extract:\n<<<\n${TEXT}\n>>>`,
        entityMap: map,
        allowRaw: true,
        promptVersion: 'mask.v2',
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DeviceUnavailableError);
    expect(generateContent).not.toHaveBeenCalled();
    expect(ledger.entriesFor('doc')).toMatchObject([
      { kind: 'blocked', step: 'mask', payload: '', routeUsed: null },
    ]);
  });

  it('refuses the early (on-device only) quick read too', async () => {
    const { gateway, generateContent } = gatewayWithoutDeviceApi();
    await expect(
      gateway.runModel({
        docId: 'doc',
        step: 'quickRead',
        prompt: 'Section:\n<<<\nMasked text.\n>>>',
        entityMap: map,
        promptVersion: 'quickRead.v2',
        schema: { name: 'test.quickRead', def: { kind: 'object', properties: {} } },
        onDeviceOnly: true,
      }),
    ).rejects.toBeInstanceOf(DeviceUnavailableError);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('still masks by pattern (Basic shield) without sending the document', async () => {
    const { gateway, generateContent } = gatewayWithoutDeviceApi();
    const { map: shielded } = await runShield(TEXT, 'doc', gateway, 2500);
    expect(shielded.shieldLevel).toBe('basic');
    expect(shielded.entities.some((e) => e.type === 'EMAIL')).toBe(true);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('refuses ONLY_ON_DEVICE diagnostics as well', async () => {
    const { gateway, generateContent } = gatewayWithoutDeviceApi();
    await expect(
      gateway.runDiagnostic({ mode: InferenceMode.ONLY_ON_DEVICE, prompt: 'Say hi.' }),
    ).rejects.toBeInstanceOf(DeviceUnavailableError);
    expect(generateContent).not.toHaveBeenCalled();
  });
});

describe('deep review on a network failure without the on-device API', () => {
  it('reports the network failure, not the lite review that could not start', async () => {
    const ledger = createLedger();
    const model: ModelLike = {
      generateContent: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
      initializeDeviceModel: vi.fn(async () => {}),
    };
    const gateway = createGateway({
      config: {
        cloudEnabled: () => true,
        cloudModelFast: () => 'fast',
        deepModels: () => ['deep'],
        ondeviceMaxInputTokens: () => 6000,
      },
      ledger,
      createModel: () => model,
      hasDeviceApi: () => false,
      sleep: async () => {},
    });
    const { deepReview } = await import('./deepReview');
    const err = await deepReview('doc', 'Masked contract text.', map, gateway, {
      promptVersion: 'v1',
      chunkChars: 2500,
      quickRead: Promise.resolve(null as never),
      online: true,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TypeError);
    expect((err as Error).message).toBe('Failed to fetch');
  });
});
