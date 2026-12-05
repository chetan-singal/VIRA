import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bikeApi, categoryApi, itemApi } from '../../api/endpoints';
import AddItemDialog from './AddItemDialog';

vi.mock('../../api/endpoints', () => ({
  itemApi: { create: vi.fn(), update: vi.fn() },
  categoryApi: { list: vi.fn(), create: vi.fn() },
  bikeApi: { list: vi.fn(), create: vi.fn() },
}));

beforeEach(() => {
  itemApi.create.mockReset();
  categoryApi.list.mockReset().mockResolvedValue([{ id: 1, name: 'Brake Parts' }]);
  bikeApi.list.mockReset().mockResolvedValue([{ id: 1, name: 'Splendor Plus' }]);
});

function setup() {
  const handlers = { onSaved: vi.fn(), onClose: vi.fn() };
  render(<AddItemDialog {...handlers} />);
  return { user: userEvent.setup(), ...handlers };
}

describe('AddItemDialog', () => {
  it('loads the categories and bikes, then shows the Items form', async () => {
    setup();
    expect(screen.getByText('Loading categories and bikes…')).toBeInTheDocument();

    expect(await screen.findByRole('textbox', { name: 'Item Name' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Add New Item' })).toBeInTheDocument();
    expect(categoryApi.list).toHaveBeenCalledTimes(1);
    expect(bikeApi.list).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('option', { name: 'Brake Parts' })).toBeInTheDocument();
  });

  it('hands the saved item to the bill', async () => {
    const saved = { id: 21, name: 'Spark Plug', unit: 'Pcs', itemType: 'MRP' };
    itemApi.create.mockResolvedValue(saved);
    const { user, onSaved } = setup();

    await user.type(await screen.findByRole('textbox', { name: 'Item Name' }), 'Spark Plug');
    await user.type(screen.getByRole('textbox', { name: 'MRP' }), '200');
    await user.type(screen.getByRole('textbox', { name: 'Default Discount %' }), '5');
    await user.click(screen.getByRole('button', { name: 'Save Item' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(itemApi.create).toHaveBeenCalledTimes(1);
  });

  it('adds nothing when it is cancelled or closed with Esc', async () => {
    const { user, onSaved, onClose } = setup();
    await screen.findByRole('textbox', { name: 'Item Name' });

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onSaved).not.toHaveBeenCalled();
    expect(itemApi.create).not.toHaveBeenCalled();
  });
});
