import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { itemApi } from '../../api/endpoints';
import ItemSearch from './ItemSearch';

vi.mock('../../api/endpoints', () => ({ itemApi: { list: vi.fn() } }));

const BRAKE_PAD = { id: 11, name: 'Brake Pad', unit: 'Pcs', itemType: 'MRP', defaultRate: 450 };
const CHAIN_SET = { id: 12, name: 'Chain Set', unit: 'Box', itemType: 'NET_RATE', defaultRate: 923.4 };

beforeEach(() => {
  itemApi.list.mockReset();
  itemApi.list.mockResolvedValue({ content: [BRAKE_PAD, CHAIN_SET], page: 0, size: 8, totalElements: 2, totalPages: 1 });
});

describe('ItemSearch', () => {
  it('searches by the typed text, eight at a time, sorted by name', async () => {
    const user = userEvent.setup();
    render(<ItemSearch onPick={vi.fn()} />);

    await user.type(screen.getByRole('combobox'), 'chain');

    await waitFor(() => expect(itemApi.list).toHaveBeenCalledWith({ q: 'chain', size: 8, sort: 'name,asc' }));
  });

  it('a pick returns id, name, unit and itemType, and the box is empty afterwards', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<ItemSearch onPick={onPick} />);

    await user.click(screen.getByRole('combobox'));
    const option = await screen.findByRole('option', { name: /^Chain Set/ });
    expect(option).toHaveTextContent('Box');
    await user.click(option);

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith({ id: 12, name: 'Chain Set', unit: 'Box', itemType: 'NET_RATE' });
    expect(screen.getByRole('combobox')).toHaveValue('');
  });

  it('a disabled box is not editable', () => {
    render(<ItemSearch onPick={vi.fn()} disabled />);

    expect(screen.getByRole('combobox')).toBeDisabled();
  });
});
