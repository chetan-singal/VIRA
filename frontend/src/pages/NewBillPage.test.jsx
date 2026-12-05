import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import {
  bikeApi, billApi, categoryApi, itemApi, pricingApi, settingsApi, setupApi, shopApi,
} from '../api/endpoints';
import { ToastProvider } from '../components/ui/Toast';
import { todayIso } from '../lib/format';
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
  21: { itemId: 21, itemType: 'MRP', mrp: 200, discountPercent: 5, rate: 190, source: 'ITEM_DEFAULT' },
};
const SETTINGS = { defaultBillType: 'CASH', defaultFocusField: 'item_search', defaultPrinter: '', dateFormat: 'DD-MM-YYYY', theme: 'light' };
const SEARCH_BOX = 'Search an item by name';

/** A stand-in for the server: it prices a body the simple way so the page has figures to show. */
function previewAnswer(body) {
  const lines = body.lines.map((line, index) => {
    const rate = line.netRate ?? (line.mrp * (100 - line.discountPercent)) / 100;
    return { itemId: line.itemId, itemName: 'x', unit: 'Pcs', itemType: line.netRate == null ? 'MRP' : 'NET_RATE', mrp: line.mrp ?? null, discountPercent: line.discountPercent ?? null, rate, qty: line.qty, amount: rate * line.qty, lineNo: index + 1 };
  });
  const net = lines.reduce((sum, line) => sum + line.amount, 0);
  const roundOff = body.roundOff ?? 0;
  return {
    lines,
    totals: { lineCount: lines.length, totalQty: lines.reduce((sum, line) => sum + line.qty, 0), totalMrp: net, totalDiscount: 0, netAmount: net, autoRoundOff: 0, roundOff, grandTotal: net + roundOff },
    previousBalance: null,
    totalDue: null,
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  setupApi.status.mockReset().mockResolvedValue({ setupComplete: true });
  settingsApi.get.mockReset().mockResolvedValue(SETTINGS);
  shopApi.get.mockReset().mockResolvedValue({ shopName: 'Test Shop' });
  billApi.nextNumber.mockReset().mockResolvedValue({ billType: 'CASH', billNo: 'C-1001' });
  billApi.preview.mockReset().mockImplementation(async (body) => previewAnswer(body));
  billApi.create.mockReset().mockResolvedValue({ id: 5, billNo: 'C-1001' });
  pricingApi.quote.mockReset().mockImplementation(async ({ itemId }) => QUOTES[itemId]);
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
const saveButton = () => screen.getByRole('button', { name: 'Save' });
const tableRows = () => within(screen.getByRole('table')).getAllByRole('row');

describe('NewBillPage', () => {
  it('waits for Settings before it starts', async () => {
    const settings = deferred();
    settingsApi.get.mockReturnValue(settings.promise);
    render(
      <MemoryRouter initialEntries={['/bills/new']}>
        <ToastProvider>
          <AppStateProvider>
            <NewBillPage />
          </AppStateProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Loading settings…')).toBeInTheDocument();
    expect(billApi.nextNumber).not.toHaveBeenCalled();

    settings.resolve(SETTINGS);
    expect(await screen.findByDisplayValue('C-1001')).toBeInTheDocument();
    expect(billApi.nextNumber).toHaveBeenCalledWith('CASH');
  });

  it('shows the next bill number, today and Cash, with the cursor in the item search', async () => {
    await renderPage();
    expect(screen.getByLabelText('Next bill no.')).toHaveValue('C-1001');
    expect(screen.getByLabelText('Next bill no.')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Date')).toHaveValue(todayIso());
    expect(screen.getByLabelText('Customer')).toHaveValue('Cash');
    expect(screen.getByPlaceholderText(SEARCH_BOX)).toHaveFocus();
    expect(screen.getByText('Search for an item above to start the bill')).toBeInTheDocument();
  });

  it('picking an item quotes it and adds a line with Qty 1, the cursor in Qty', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');

    expect(pricingApi.quote).toHaveBeenCalledWith({ itemId: 11, customer: 'CASH' });
    const qty = await screen.findByLabelText('Qty of line 1');
    expect(qty).toHaveValue('1');
    expect(qty).toHaveFocus();
    expect(screen.getByLabelText('MRP of line 1')).toHaveValue('500');
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('10');
    expect(within(screen.getByRole('table')).getByText('Brake Pad')).toBeInTheDocument();
    expect(await screen.findAllByText('₹450.00', { selector: '.nb-figure span' })).toHaveLength(2); // Rate and Amount
  });

  it('the same item picked twice makes two lines', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');
    await pickItem(user, 'Brake Pad');

    expect(await screen.findByLabelText('Qty of line 2')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getAllByText('Brake Pad')).toHaveLength(2);
    expect(pricingApi.quote).toHaveBeenCalledTimes(2);
  });

  it('a Qty change sends one preview 150 ms later and the totals show the server figures', async () => {
    billApi.preview.mockImplementation(async (body) => ({
      lines: body.lines.map((line, index) => ({ itemId: line.itemId, rate: 111.11, amount: 222.22, qty: line.qty, lineNo: index + 1 })),
      totals: { lineCount: body.lines.length, totalQty: 3, totalMrp: 1234.5, totalDiscount: 99.9, netAmount: 7777.7, autoRoundOff: 0.07, roundOff: 0.07, grandTotal: 7777.77 },
      previousBalance: null,
      totalDue: null,
    }));
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    expect(await screen.findByText('₹7,777.77')).toBeInTheDocument();
    expect(screen.getByText('₹111.11')).toBeInTheDocument();
    expect(screen.getByText('₹222.22')).toBeInTheDocument();

    const before = billApi.preview.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Qty of line 1'), { target: { value: '3' } });
    expect(billApi.preview).toHaveBeenCalledTimes(before); // nothing yet: the call waits 150 ms
    await waitFor(() => expect(billApi.preview).toHaveBeenCalledTimes(before + 1));
    expect(lastPreviewBody()).toEqual({
      billId: null, billType: 'CASH', partyId: null, roundOff: null,
      lines: [{ itemId: 11, qty: 3, mrp: 500, discountPercent: 10 }],
    });
  });

  it('Qty ignores letters, a minus sign and a dot', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    const qty = await screen.findByLabelText('Qty of line 1');

    await user.clear(qty);
    await user.type(qty, 'a-1.5b2');
    expect(qty).toHaveValue('152');
  });

  it('Remove deletes the line and the totals refresh', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');

    await user.click(screen.getByRole('button', { name: 'Remove line 1' }));

    expect(screen.queryByLabelText('Qty of line 1')).not.toBeInTheDocument();
    expect(screen.getByText('Search for an item above to start the bill')).toBeInTheDocument();
    await waitFor(() => expect(lastPreviewBody().lines).toEqual([]));
  });

  it('a typed Round Off is sent as roundOff and Auto sends null', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');

    fireEvent.change(screen.getByLabelText('Round Off'), { target: { value: '1.6' } });
    await waitFor(() => expect(lastPreviewBody().roundOff).toBe(1.6));

    await user.click(screen.getByRole('button', { name: 'Auto' }));
    await waitFor(() => expect(lastPreviewBody().roundOff).toBeNull());
  });

  it('Save sends the exact body, shows the issued number, empties the screen and reads the next number', async () => {
    billApi.nextNumber
      .mockResolvedValueOnce({ billType: 'CASH', billNo: 'C-1001' })
      .mockResolvedValue({ billType: 'CASH', billNo: 'C-1002' });
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');
    await waitFor(() => expect(saveButton()).toBeEnabled());

    await user.click(saveButton());

    expect(billApi.create).toHaveBeenCalledTimes(1);
    expect(billApi.create).toHaveBeenCalledWith({
      billType: 'CASH', partyId: null, billDate: todayIso(), roundOff: null,
      lines: [{ itemId: 11, qty: 1, mrp: 500, discountPercent: 10 }],
    });
    expect(await screen.findByText('Bill C-1001 saved')).toBeInTheDocument();
    expect(await screen.findByDisplayValue('C-1002')).toBeInTheDocument();
    expect(screen.getByText('Search for an item above to start the bill')).toBeInTheDocument();
    expect(billApi.nextNumber).toHaveBeenCalledTimes(2);
  });

  it('a 400 puts its message under the cell and keeps the lines, and a 409 shows in the alert', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');
    await waitFor(() => expect(saveButton()).toBeEnabled());

    billApi.create.mockRejectedValueOnce(new ApiError({
      status: 400, code: 'VALIDATION_FAILED', message: 'Please correct the highlighted fields.',
      fieldErrors: [{ field: 'lines[0].qty', message: 'must be greater than or equal to 1' }],
    }));
    await user.click(saveButton());

    const row = within(tableRows()[1]);
    expect(await row.findByText('must be greater than or equal to 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Qty of line 1')).toBeInTheDocument();

    billApi.create.mockRejectedValueOnce(new ApiError({ status: 409, code: 'PARTY_INACTIVE', message: 'This party is deleted and cannot be billed.' }));
    await user.click(saveButton());

    expect(await screen.findByText('This party is deleted and cannot be billed.')).toBeInTheDocument();
    expect(screen.getByLabelText('Qty of line 1')).toBeInTheDocument();
  });

  it('Save is disabled with no lines and while a preview is pending', async () => {
    const user = await renderPage();
    expect(saveButton()).toBeDisabled();

    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');
    await waitFor(() => expect(saveButton()).toBeEnabled());

    const slow = deferred();
    billApi.preview.mockReturnValueOnce(slow.promise);
    fireEvent.change(screen.getByLabelText('Qty of line 1'), { target: { value: '4' } });
    expect(saveButton()).toBeDisabled();
    await waitFor(() => expect(lastPreviewBody().lines[0].qty).toBe(4));
    expect(saveButton()).toBeDisabled();

    slow.resolve(previewAnswer(lastPreviewBody()));
    await waitFor(() => expect(saveButton()).toBeEnabled());
  });

  it('Clear asks first when there are lines', async () => {
    const user = await renderPage();
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');

    await user.click(screen.getByRole('button', { name: 'Clear' }));
    const dialog = await screen.findByRole('dialog', { name: 'Clear this bill?' });
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Qty of line 1')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Clear this bill?' })).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(screen.queryByLabelText('Qty of line 1')).not.toBeInTheDocument());
    expect(screen.getByText('Search for an item above to start the bill')).toBeInTheDocument();
  });

  it('Add New Item puts the saved item on the bill as a new line and leaves the others alone', async () => {
    itemApi.create.mockResolvedValue({ id: 21, name: 'Spark Plug', unit: 'Pcs', itemType: 'MRP' });
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    fireEvent.change(await screen.findByLabelText('Qty of line 1'), { target: { value: '3' } });

    await user.click(screen.getByRole('button', { name: 'Add New Item' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add New Item' });
    await user.type(await within(dialog).findByRole('textbox', { name: 'Item Name' }), 'Spark Plug');
    await user.type(within(dialog).getByRole('textbox', { name: 'MRP' }), '200');
    await user.type(within(dialog).getByRole('textbox', { name: 'Default Discount %' }), '5');
    await user.click(within(dialog).getByRole('button', { name: 'Save Item' }));

    expect(await screen.findByLabelText('Qty of line 2')).toHaveFocus();
    expect(screen.getByLabelText('Qty of line 1')).toHaveValue('3');
    expect(within(screen.getByRole('table')).getByText('Spark Plug')).toBeInTheDocument();
    expect(pricingApi.quote).toHaveBeenLastCalledWith({ itemId: 21, customer: 'CASH' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
