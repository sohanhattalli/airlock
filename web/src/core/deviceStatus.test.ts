import { describe, expect, it, vi } from 'vitest';
import { readDeviceStatus } from './deviceStatus';
import { hasOnDeviceApi } from './deviceStatus';

function fakeScope(availability: () => Promise<string>) {
  const api = { availability: vi.fn(availability), create: vi.fn(), prompt: vi.fn() };
  return { scope: { LanguageModel: api }, api };
}

describe('readDeviceStatus', () => {
  it('reports "unsupported" when the API does not exist', async () => {
    expect(await readDeviceStatus({})).toEqual({ ok: true, availability: 'unsupported' });
  });

  it('returns the availability and never creates a session or prompts', async () => {
    const { scope, api } = fakeScope(() => Promise.resolve('downloadable'));
    expect(await readDeviceStatus(scope)).toEqual({ ok: true, availability: 'downloadable' });
    expect(api.availability).toHaveBeenCalledTimes(1);
    expect(api.availability).toHaveBeenCalledWith({
      expectedInputs: [{ type: 'text', languages: ['en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
    });
    expect(api.create).not.toHaveBeenCalled();
    expect(api.prompt).not.toHaveBeenCalled();
  });

  it('returns errors and unknown values as failures instead of throwing', async () => {
    const boom = new Error('boom');
    expect(await readDeviceStatus(fakeScope(() => Promise.reject(boom)).scope)).toEqual({
      ok: false,
      error: boom,
    });
    const odd = await readDeviceStatus(fakeScope(() => Promise.resolve('maybe')).scope);
    expect(odd.ok).toBe(false);
  });
});

describe('hasOnDeviceApi', () => {
  it('reads only whether LanguageModel exists', () => {
    expect(hasOnDeviceApi({})).toBe(false);
    expect(hasOnDeviceApi({ LanguageModel: {} })).toBe(true);
  });
});
