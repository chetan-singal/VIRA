import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { partyApi } from '../../api/endpoints';
import PartyPicker from './PartyPicker';

vi.mock('../../api/endpoints', async (importOriginal) => ({
  ...(await importOriginal()),
  partyApi: { list: vi.fn() },
}));

beforeEach(() => {
  partyApi.list.mockReset();
  partyApi.list.mockResolvedValue({
    content: [{ id: 9, name: 'Ramesh Motors', city: 'Ludhiana', phone: null }],
    page: 0, size: 8, totalElements: 1, totalPages: 1,
  });
});

describe('PartyPicker', () => {
  it('a pick reports the id and name of the party', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PartyPicker value={null} onChange={onChange} />);

    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: /^Ramesh Motors/ }));

    expect(onChange).toHaveBeenCalledWith({ id: 9, label: 'Ramesh Motors' });
  });
});
