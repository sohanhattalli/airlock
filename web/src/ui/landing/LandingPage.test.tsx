import { render, screen, within } from '@testing-library/react';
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

  it('shows only numbers from measured.json, with their date', () => {
    renderAt('/');
    const proof = screen.getByRole('region', { name: 'Measured results' });
    for (const p of measured.proof) expect(within(proof).getByText(p.label)).toBeInTheDocument();
    expect(within(proof).getByText(new RegExp(measured.label))).toBeInTheDocument();
  });

  it('has every section and question', () => {
    renderAt('/');
    for (const name of [
      /Everything that identifies you/,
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
});
