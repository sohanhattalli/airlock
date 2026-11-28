// docs/proof.json holds only numbers from actual runs: every section names its run, and the
// offline sections equal a fresh run of the current code (so they cannot go stale silently).
import { describe, expect, it } from 'vitest';
import proofFile from '../../../docs/proof.json';
import { loadCleanFixtures, loadFixtures } from '../core/testing/fixtures';
import { evaluateBasicShield, evaluateInjectionWarnings } from './evalOffline';
import { metaProblems, withSection, type Proof } from './proof';

const proof = proofFile as unknown as Proof;

describe('docs/proof.json', () => {
  it('names the run behind every section: date, commit, command, model and fixtures', () => {
    expect(Object.keys(proof.sections).length).toBeGreaterThan(0);
    for (const [key, s] of Object.entries(proof.sections))
      expect([key, metaProblems(s.meta)]).toEqual([key, []]);
  });

  it('refuses a section without run details', () => {
    expect(() =>
      withSection({ sections: {} }, 'x', {
        meta: {
          ranAt: 'soon',
          gitCommit: '',
          command: '',
          model: '',
          fixtureCount: 0,
          fixtures: [],
        },
        results: { recall: 99 },
      }),
    ).toThrow(/Refusing to write/);
  });

  it('matches a fresh offline run of the current code (re-run npm run eval:offline if not)', async () => {
    const fixtures = loadFixtures();
    const clean = loadCleanFixtures();
    const injection = fixtures.filter((f) => (f.truth.injections ?? []).length > 0);
    expect(proof.sections.basicShieldMasking?.results).toEqual(await evaluateBasicShield(fixtures));
    expect(proof.sections.basicShieldMaskingClean?.results).toEqual(
      await evaluateBasicShield(clean),
    );
    expect(proof.sections.injectionWarning?.results).toEqual(
      await evaluateInjectionWarnings(clean, injection),
    );
    expect(proof.sections.basicShieldMasking?.meta.fixtureCount).toBe(fixtures.length);
    expect(proof.sections.basicShieldMaskingClean?.meta.fixtureCount).toBe(clean.length);
  });

  it('has no deep review numbers until the cloud run writes them', () => {
    const deep = proof.sections.deepReview;
    if (deep) expect(deep.meta.command).toBe('npm run eval:cloud');
  });
});
