import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { pricingApi } from '../../api/endpoints';
import ChangeCustomerDialog from './ChangeCustomerDialog';

vi.mock('../../api/endpoints', () => ({ pricingApi: { quote: vi.fn() } }));

const PARTY_TARGET = { billType: 'PARTY', partyId: 7 };
const PARTY_QUOTES = {
  11: { itemId: 11, itemType: 'MRP', mrp: 500, discountPercent: 20, rate: 400, source: 'PARTY_OVERRIDE' },
  12: { itemId: 12, itemType: 'NET_RATE', mrp: null, discountPercent: null, rate: 900, source: 'PARTY_OVERRIDE' },
};

function mrpLine(extra = {}) {
  return {
    key: 1, itemId: 11, keepLineNo: null, name: 'Brake Pad', unit: 'Pcs', itemType: 'MRP',
    mrp: '500', discountPercent: '10', netRate: '', qty: '3',
    base: { mrp: '500', discountPercent: '10', netRate: '' }, ...extra,
  };
}

function netLine(extra = {}) {
  return {
    key: 2, itemId: 12, keepLineNo: null, name: 'Chain Set', unit: 'Box', itemType: 'NET_RATE',
    mrp: '', discountPercent: '', netRate: '923.4', qty: '1',
    base: { mrp: '', discountPercent: '', netRate: '923.4' }, ...extra,
  };
}

function setup(props = {}) {
  const handlers = { onReload: vi.fn(), onKeep: vi.fn(), onCancel: vi.fn() };
  const view = render(
    <ChangeCustomerDialog
      lines={[mrpLine(), netLine()]}
      from="Cash"
      to="Ramesh Motors"
      target={PARTY_TARGET}
      {...handlers}
      {...props}
    />,
  );
  return { ...handlers, ...view, user: userEvent.setup() };
}

beforeEach(() => {
  pricingApi.quote.mockReset();
  pricingApi.quote.mockImplementation(async ({ itemId }) => PARTY_QUOTES[itemId]);
});

describe('ChangeCustomerDialog', () => {
  it('offers Reload prices, Keep current prices and Cancel, with the focus on Keep current prices', async () => {
    const { user, onKeep, onCancel, onReload } = setup();
    const dialog = screen.getByRole('dialog', { name: 'Change customer' });
    expect(dialog).toHaveTextContent('changes from Cash to Ramesh Motors');
    const names = within(dialog).getAllByRole('button').map((b) => b.textContent).filter(Boolean);
    expect(names).toEqual(['Reload prices', 'Keep current prices', 'Cancel']);
    expect(screen.getByRole('button', { name: 'Keep current prices' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Keep current prices' }));
    expect(onKeep).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onReload).not.toHaveBeenCalled();
    expect(pricingApi.quote).not.toHaveBeenCalled();
  });

  it('Reload prices asks for every line that has an item for the new customer, keeps Qty and makes a kept line ordinary', async () => {
    const { user, onReload } = setup({ lines: [mrpLine({ keepLineNo: 2 }), netLine()] });

    await user.click(screen.getByRole('button', { name: 'Reload prices' }));

    await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
    expect(pricingApi.quote).toHaveBeenCalledTimes(2);
    expect(pricingApi.quote).toHaveBeenCalledWith({ itemId: 11, customer: 'PARTY', partyId: 7 });
    expect(pricingApi.quote).toHaveBeenCalledWith({ itemId: 12, customer: 'PARTY', partyId: 7 });

    const [first, second] = onReload.mock.calls[0][0];
    expect(first).toMatchObject({
      key: 1, itemId: 11, keepLineNo: null, qty: '3', mrp: '500', discountPercent: '20',
      base: { mrp: '500', discountPercent: '20' },
    });
    expect(second).toMatchObject({ key: 2, itemId: 12, qty: '1', netRate: '900', base: { netRate: '900' } });
  });

  it('a line whose item was deleted keeps its saved prices, and the dialog says so', async () => {
    const orphan = mrpLine({ itemId: null, keepLineNo: 1, name: 'Old Pad', mrp: '480', discountPercent: '5' });
    const { user, onReload } = setup({ lines: [orphan, netLine()] });
    expect(screen.getByRole('dialog')).toHaveTextContent('1 line whose item no longer exists keeps its saved price.');

    await user.click(screen.getByRole('button', { name: 'Reload prices' }));

    await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
    expect(pricingApi.quote).toHaveBeenCalledTimes(1);
    expect(pricingApi.quote).toHaveBeenCalledWith({ itemId: 12, customer: 'PARTY', partyId: 7 });
    const [kept, ordinary] = onReload.mock.calls[0][0];
    expect(kept).toEqual(orphan);
    expect(ordinary).toMatchObject({ itemId: 12, netRate: '900' });
  });

  it('a failing quote shows inside the dialog and returns nothing', async () => {
    pricingApi.quote.mockRejectedValue(new ApiError({ status: 500, code: 'INTERNAL', message: 'Pricing is down.', fieldErrors: [] }));
    const { user, onReload, onCancel } = setup({ target: { billType: 'CASH', partyId: null } });

    await user.click(screen.getByRole('button', { name: 'Reload prices' }));

    expect(await within(screen.getByRole('dialog')).findByText(/Pricing is down/)).toBeInTheDocument();
    expect(onReload).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(pricingApi.quote).toHaveBeenCalledWith({ itemId: 11, customer: 'CASH' });
    expect(screen.getByRole('dialog', { name: 'Change customer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep current prices' })).toHaveFocus();
  });
});
