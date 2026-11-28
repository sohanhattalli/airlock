// Copying masked text must give "[PERSON_1]", while screen readers still hear "Person hidden as PERSON_1".
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EntityChip } from './EntityChip';
import { MaskedValue } from './MaskedValue';

describe('placeholder chips', () => {
  it('EntityChip: copied text is the placeholder; the accessible name says what was hidden', () => {
    const { container } = render(
      <p>
        Landlord: <EntityChip kind="person" placeholder="[PERSON_1]" />.
      </p>,
    );
    expect(container.textContent).toBe('Landlord: [PERSON_1].');
    expect(screen.getByRole('img', { name: 'Person hidden as PERSON_1' })).toBeInTheDocument();
  });

  it('MaskedValue: the decrypting chip also copies as the placeholder, once it settles', async () => {
    const { container } = render(
      <p>
        Tenant{' '}
        <MaskedValue value="Ada Example" kind="person" placeholder="[PERSON_2]" state="masked" />{' '}
        signs.
      </p>,
    );
    expect(screen.getByRole('img', { name: 'Person hidden as PERSON_2' })).toBeInTheDocument();
    await waitFor(() => expect(container.textContent).toBe('Tenant [PERSON_2] signs.'), {
      timeout: 2000,
    });
    expect(container.textContent).not.toMatch(/hidden as/);
  });
});
