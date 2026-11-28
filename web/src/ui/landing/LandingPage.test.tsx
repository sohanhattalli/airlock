import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { App } from '../../App';
import { measured } from '../../content/measured';
import { LEGAL_LINE } from '../shell/Footer';
import { PASTE_PATH, SAMPLE_PATH } from './paths';

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

describe('Landing page', () => {
  it('leads with the headline and both actions', () => {
    renderAt('/');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Read it before you sign it.',
    );
    const hero = screen.getByRole('region', { name: 'Introduction' });
    expect(within(hero).getByRole('link', { name: /Try a sample contract/ })).toHaveAttribute(
      'href',
      SAMPLE_PATH,
    );
    expect(within(hero).getByRole('link', { name: /Paste your own/ })).toHaveAttribute(
      'href',
      PASTE_PATH,
    );
  });

  it('carries the legal line', () => {
    renderAt('/');
    expect(screen.getByText(LEGAL_LINE)).toBeInTheDocument();
  });

  it('shows only numbers derived from docs/proof.json, with their date', () => {
    renderAt('/');
    const results = document.getElementById('results')!;
    for (const r of measured.results)
      expect(within(results).getByText(r.label)).toBeInTheDocument();
    expect(within(results).getAllByRole('listitem')).toHaveLength(measured.results.length);
    expect(within(results).getByText(measured.limits)).toBeInTheDocument();
    expect(within(results).getByText(new RegExp(measured.label))).toBeInTheDocument();
    // The proof strip appears only once the Full shield run is in proof.json.
    const strip = screen.queryByRole('region', { name: 'Measured results' });
    if (measured.proof.length === 0) expect(strip).toBeNull();
    else
      for (const p of measured.proof) expect(within(strip!).getByText(p.label)).toBeInTheDocument();
  });

  it('shows no stale or single-test figures', () => {
    renderAt('/');
    expect(document.body.textContent).not.toMatch(
      /\b3 of 3\b|\b5 of 5\b|mask\.v\d|v1:|Nov 24|24 to 26|Provisional/,
    );
  });

  it('never says "Unavailable" on the landing page', async () => {
    renderAt('/');
    // jsdom has no on-device model, so the live phase settles on "unavailable".
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Full shield needs Chrome/ })).toBeInTheDocument(),
    );
    expect(document.body.textContent).not.toMatch(/unavailable/i);
  });

  it('puts the pause control beside the airlock title, with an accessible label', () => {
    renderAt('/');
    const title = screen.getByRole('heading', { level: 2, name: /Only placeholders/ });
    expect(
      within(title.parentElement!).getByRole('button', { name: 'Pause the animation' }),
    ).toBeInTheDocument();
  });

  it('has every section and question', () => {
    renderAt('/');
    for (const name of [
      /Everything that identifies you/,
      /Only placeholders cross the line/,
      /One SDK/,
      /Measured, not promised/,
      /Before you try it/,
    ]) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    for (const q of [
      'Is this legal advice?',
      'What exactly is sent?',
      'What if a name is missed?',
      'Does it work offline?',
      'Which browsers does it support?',
    ]) {
      expect(screen.getByRole('button', { name: q })).toBeInTheDocument();
    }
  });

  it('never uses the banned hype words', () => {
    renderAt('/');
    expect(document.body.textContent).not.toMatch(/revolutionary|seamless|cutting-edge|unleash/i);
  });

  it('places the airlock between How it works and the hybrid design, with a working step list', () => {
    renderAt('/');
    const ids = [...document.querySelectorAll('main section[id]')].map((el) => el.id);
    expect(ids.indexOf('airlock')).toBe(ids.indexOf('how') + 1);
    expect(ids.indexOf('hybrid')).toBe(ids.indexOf('airlock') + 1);
    const steps = within(document.getElementById('airlock')!).getAllByRole('button', {
      name: /^[1-4]\. /,
    });
    const titles = ['1. Mask', '2. Check', '3. Review', '4. Restore'];
    expect(steps.map((b, i) => b.textContent?.startsWith(titles[i]!))).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});
