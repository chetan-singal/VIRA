import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import {
  bikeApi, billApi, categoryApi, itemApi, pricingApi, settingsApi, setupApi, shopApi,
} from '../api/endpoints';
import { ToastProvider } from '../components/ui/Toast';
import { AppStateProvider } from '../state/AppState';
import NewBillPage from './NewBillPage';

vi.mock('../api/endpoints', () => ({
  billApi: { preview: vi.fn(), nextNumber: vi.fn(), create: vi.fn() },
  pricingApi: { quote: vi.fn(), savePermanent: vi.fn() },
  itemApi: { list: vi.fn(), create: vi.fn(), update: vi.fn() },
  categoryApi: { list: vi.fn(), create: vi.fn() },
  bikeApi: { list: vi.fn(), create: vi.fn() },
  setupApi: { status: vi.fn() },
  settingsApi: { get: vi.fn() },
  shopApi: { get: vi.fn() },
}));

const BRAKE_PAD = { id: 11, name: 'Brake Pad', unit: 'Pcs', itemType: 'MRP', defaultRate: 450 };
const CHAIN_SET = { id: 12, name: 'Chain Set', unit: 'Box', itemType: 'NET_RATE', defaultRate: 923.4 };
const QUOTES = {
  11: { itemId: 11, itemType: 'MRP', mrp: 500, discountPercent: 10, rate: 450, source: 'ITEM_DEFAULT' },
  12: { itemId: 12, itemType: 'NET_RATE', mrp: null, discountPercent: null, rate: 923.4, source: 'ITEM_DEFAULT' },
};
const SETTINGS = { defaultBillType: 'CASH', defaultFocusField: 'item_search', defaultPrinter: '', dateFormat: 'DD-MM-YYYY', theme: 'light' };
const SEARCH_BOX = 'Search an item by name';

/** A stand-in for the server: it prices a body the simple way so the page has figures to show. */
function previewAnswer(body) {
  let net = 0;
  let totalQty = 0;
  const lines = body.lines.map((line, index) => {
    const rate = line.netRate ?? (line.mrp * (100 - line.discountPercent)) / 100;
    net += rate * line.qty;
    totalQty += line.qty;
    return { itemId: line.itemId, itemName: 'x', unit: 'Pcs', rate, qty: line.qty, amount: rate * line.qty, lineNo: index + 1 };
  });
  return {
    lines,
    totals: { lineCount: lines.length, totalQty, totalMrp: net, totalDiscount: 0, netAmount: net, autoRoundOff: 0, roundOff: 0, grandTotal: net },
    previousBalance: null,
    totalDue: null,
  };
}

beforeEach(() => {
  setupApi.status.mockReset().mockResolvedValue({ setupComplete: true });
  settingsApi.get.mockReset().mockResolvedValue(SETTINGS);
  shopApi.get.mockReset().mockResolvedValue({ shopName: 'Test Shop' });
  billApi.nextNumber.mockReset().mockResolvedValue({ billType: 'CASH', billNo: 'C-1001' });
  billApi.preview.mockReset().mockImplementation(async (body) => previewAnswer(body));
  billApi.create.mockReset().mockResolvedValue({ id: 5, billNo: 'C-1001' });
  pricingApi.quote.mockReset().mockImplementation(async ({ itemId }) => QUOTES[itemId]);
  pricingApi.savePermanent.mockReset();
  itemApi.list.mockReset().mockResolvedValue({ content: [BRAKE_PAD, CHAIN_SET], page: 0, size: 8, totalElements: 2, totalPages: 1 });
  itemApi.create.mockReset();
  categoryApi.list.mockReset().mockResolvedValue([]);
  bikeApi.list.mockReset().mockResolvedValue([]);
});

async function renderPage() {
  render(
    <MemoryRouter initialEntries={['/bills/new']}>
      <ToastProvider>
        <AppStateProvider>
          <Routes>
            <Route path="/bills/new" element={<NewBillPage />} />
            <Route path="/" element={<div>Home screen</div>} />
          </Routes>
        </AppStateProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
  await screen.findByDisplayValue('C-1001');
  return userEvent.setup();
}

async function pickItem(user, name) {
  await user.click(screen.getByPlaceholderText(SEARCH_BOX));
  await user.click(await screen.findByRole('option', { name: new RegExp(`^${name}`) }));
}

const lastPreviewBody = () => billApi.preview.mock.calls.at(-1)[0];
const noDialog = () => expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

/** Types into a priced box and leaves it, the way a click or Tab elsewhere does; next is the box that gets the focus. */
function typeAndLeave(box, text, next = null) {
  fireEvent.change(box, { target: { value: text } });
  fireEvent.blur(box, { relatedTarget: next });
}

describe('NewBillPage saved-pricing popup', () => {
  it('opens for a changed MRP and not for the same number written differently', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    const mrp = await screen.findByLabelText('MRP of line 1');

    typeAndLeave(mrp, '550');
    const dialog = await screen.findByRole('dialog', { name: 'Change MRP' });
    expect(dialog).toHaveTextContent('You changed the MRP of Brake Pad from ₹500 to ₹550.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(mrp).toHaveValue('500');

    typeAndLeave(mrp, '500.00');
    noDialog();
    expect(mrp).toHaveValue('500.00');
  });

  it('This Bill Only keeps the typed value, asks the server nothing and sends the value with the next preview', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    const mrp = await screen.findByLabelText('MRP of line 1');

    await user.click(mrp);
    fireEvent.change(mrp, { target: { value: '550' } });
    fireEvent.keyDown(mrp, { key: 'Enter' });

    const dialog = await screen.findByRole('dialog', { name: 'Change MRP' });
    expect(within(dialog).getByRole('button', { name: 'This Bill Only' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'This Bill Only' }));

    noDialog();
    expect(screen.getByLabelText('Qty of line 1')).toHaveFocus(); // Enter moved there and the popup handed it back
    expect(mrp).toHaveValue('550');
    expect(pricingApi.savePermanent).not.toHaveBeenCalled();
    expect(pricingApi.quote).toHaveBeenCalledTimes(1); // the pick, nothing since
    await waitFor(() => expect(lastPreviewBody().lines[0]).toEqual({ itemId: 11, qty: 1, mrp: 550, discountPercent: 10 }));
    expect(await screen.findAllByText('₹495.00', { selector: '.nb-figure span' })).toHaveLength(2); // Rate and Amount

    fireEvent.blur(mrp); // 550 is now this line's base, so leaving the box again asks nothing
    noDialog();
  });

  it('Cancel puts the old value back and sends no pricing request, and the next change asks again', async () => {
    const user = await renderPage();
    await pickItem(user, 'Chain Set');
    const rate = await screen.findByLabelText('Net Rate of line 1');
    const qty = screen.getByLabelText('Qty of line 1');
    const quoted = pricingApi.quote.mock.calls.length;

    act(() => document.activeElement.blur()); // a browser has no focused box while it handles the blur of a Tab
    typeAndLeave(rate, '900', qty);
    const dialog = await screen.findByRole('dialog', { name: 'Change Net Rate' });
    expect(dialog).toHaveTextContent('You changed the Net Rate of Chain Set from ₹923.4 to ₹900.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    noDialog();
    expect(qty).toHaveFocus(); // the cursor goes to the box the user was heading for
    expect(rate).toHaveValue('923.4');
    expect(pricingApi.savePermanent).not.toHaveBeenCalled();
    expect(pricingApi.quote).toHaveBeenCalledTimes(quoted);
    await waitFor(() => expect(lastPreviewBody().lines[0]).toEqual({ itemId: 12, qty: 1, netRate: 923.4 }));

    typeAndLeave(rate, '900');
    expect(await screen.findByRole('dialog', { name: 'Change Net Rate' })).toBeInTheDocument();
  });

  it('Save Permanently posts the change at once, before any bill is saved, and the line takes the answer', async () => {
    pricingApi.savePermanent.mockResolvedValue({ itemId: 11, itemType: 'MRP', mrp: 550, discountPercent: 10, rate: 495, source: 'ITEM_DEFAULT' });
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    const mrp = await screen.findByLabelText('MRP of line 1');

    typeAndLeave(mrp, '550.00');
    const dialog = await screen.findByRole('dialog', { name: 'Change MRP' });
    await user.click(within(dialog).getByRole('button', { name: 'Save Permanently' }));

    expect(pricingApi.savePermanent).toHaveBeenCalledTimes(1);
    expect(pricingApi.savePermanent).toHaveBeenCalledWith({ itemId: 11, customer: 'CASH', partyId: null, field: 'MRP', newValue: 550 });
    expect(billApi.create).not.toHaveBeenCalled();
    await waitFor(() => noDialog());
    expect(mrp).toHaveValue('550'); // the server's answer, not the 550.00 that was typed
    await waitFor(() => expect(lastPreviewBody().lines[0].mrp).toBe(550));

    fireEvent.blur(mrp); // the answer is the cell's new base: nothing more to ask
    noDialog();
  });

  it('a pick after a permanent change gets the new quote, and a line already on the bill keeps what it has', async () => {
    const after = { itemId: 11, itemType: 'MRP', mrp: 500, discountPercent: 15, rate: 425, source: 'CASH_OVERRIDE' };
    pricingApi.savePermanent.mockImplementation(async () => {
      pricingApi.quote.mockImplementation(async () => after); // the server now quotes the saved discount
      return after;
    });
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 2');

    typeAndLeave(screen.getByLabelText('Discount % of line 1'), '15');
    const dialog = await screen.findByRole('dialog', { name: 'Change Discount' });
    expect(dialog).toHaveTextContent('Save Permanently stores this as the Cash discount for this item.');
    await user.click(within(dialog).getByRole('button', { name: 'Save Permanently' }));

    expect(pricingApi.savePermanent).toHaveBeenCalledWith({ itemId: 11, customer: 'CASH', partyId: null, field: 'DISCOUNT_PERCENT', newValue: 15 });
    await waitFor(() => noDialog());
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('15');
    expect(screen.getByLabelText('Discount % of line 2')).toHaveValue('10'); // already on the bill: keeps what it has

    await pickItem(user, 'Brake Pad');
    expect(await screen.findByLabelText('Discount % of line 3')).toHaveValue('15');
    expect(pricingApi.quote).toHaveBeenLastCalledWith({ itemId: 11, customer: 'CASH' });
  });

  it('a Qty change never opens the popup, and a refused permanent change keeps it open with the message', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    const qty = await screen.findByLabelText('Qty of line 1');

    typeAndLeave(qty, '3');
    fireEvent.keyDown(qty, { key: 'Enter' });
    noDialog();

    const refusal = new ApiError({
      status: 400, code: 'VALIDATION_FAILED', message: 'Please correct the highlighted fields.',
      fieldErrors: [{ field: 'newValue', message: 'must be greater than 0' }],
    });
    pricingApi.savePermanent
      .mockRejectedValueOnce(refusal)
      .mockResolvedValueOnce({ itemId: 11, itemType: 'MRP', mrp: 550, discountPercent: 10, rate: 495, source: 'ITEM_DEFAULT' });
    const mrp = screen.getByLabelText('MRP of line 1');
    typeAndLeave(mrp, '550');
    const dialog = await screen.findByRole('dialog', { name: 'Change MRP' });
    await user.click(within(dialog).getByRole('button', { name: 'Save Permanently' }));

    expect(await within(dialog).findByText('must be greater than 0')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Change MRP' })).toBeInTheDocument();
    expect(mrp).toHaveValue('550'); // nothing was taken from the refused call
    expect(billApi.create).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Save Permanently' }));
    await waitFor(() => noDialog());
    expect(pricingApi.savePermanent).toHaveBeenCalledTimes(2);
    expect(mrp).toHaveValue('550');
  });
});
