import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import {
  bikeApi, billApi, categoryApi, itemApi, partyApi, pricingApi, settingsApi, setupApi, shopApi,
} from '../api/endpoints';
import { ToastProvider } from '../components/ui/Toast';
import { AppStateProvider } from '../state/AppState';
import NewBillPage from './NewBillPage';

vi.mock('../api/endpoints', () => ({
  billApi: { preview: vi.fn(), nextNumber: vi.fn(), create: vi.fn() },
  pricingApi: { quote: vi.fn(), savePermanent: vi.fn() },
  itemApi: { list: vi.fn(), create: vi.fn(), update: vi.fn() },
  partyApi: { list: vi.fn(), get: vi.fn() },
  categoryApi: { list: vi.fn(), create: vi.fn() },
  bikeApi: { list: vi.fn(), create: vi.fn() },
  setupApi: { status: vi.fn() },
  settingsApi: { get: vi.fn() },
  shopApi: { get: vi.fn() },
}));

const BRAKE_PAD = { id: 11, name: 'Brake Pad', unit: 'Pcs', itemType: 'MRP', defaultRate: 450 };
const QUOTE = { itemId: 11, itemType: 'MRP', mrp: 500, discountPercent: 10, rate: 450, source: 'ITEM_DEFAULT' };
const SETTINGS = { defaultBillType: 'CASH', defaultFocusField: 'item_search', defaultPrinter: '', dateFormat: 'DD-MM-YYYY', theme: 'light' };
const SEARCH_BOX = 'Search an item by name';

/** A stand-in for the server: it prices a body the simple way so the page has figures to show. */
function previewAnswer(body) {
  const lines = body.lines.map((line, index) => {
    const rate = line.netRate ?? (line.mrp * (100 - line.discountPercent)) / 100;
    return { itemId: line.itemId, itemName: 'x', unit: 'Pcs', itemType: 'MRP', mrp: line.mrp ?? null, discountPercent: line.discountPercent ?? null, rate, qty: line.qty, amount: rate * line.qty, lineNo: index + 1 };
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

const scrollIntoView = vi.fn();

beforeEach(() => {
  window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
  scrollIntoView.mockReset();
  setupApi.status.mockReset().mockResolvedValue({ setupComplete: true });
  settingsApi.get.mockReset().mockResolvedValue(SETTINGS);
  shopApi.get.mockReset().mockResolvedValue({ shopName: 'Test Shop' });
  billApi.nextNumber.mockReset().mockImplementation(async (billType) => ({ billType, billNo: billType === 'PARTY' ? 'P-2001' : 'C-1001' }));
  billApi.preview.mockReset().mockImplementation(async (body) => previewAnswer(body));
  billApi.create.mockReset().mockResolvedValue({ id: 5, billNo: 'C-1001' });
  pricingApi.quote.mockReset().mockResolvedValue(QUOTE);
  pricingApi.savePermanent.mockReset();
  itemApi.list.mockReset().mockResolvedValue({ content: [BRAKE_PAD], page: 0, size: 8, totalElements: 1, totalPages: 1 });
  partyApi.list.mockReset().mockResolvedValue({ content: [], page: 0, size: 8, totalElements: 0, totalPages: 1 });
  partyApi.get.mockReset().mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: 'Party not found', fieldErrors: [] }));
  categoryApi.list.mockReset().mockResolvedValue([]);
  bikeApi.list.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  delete window.HTMLElement.prototype.scrollIntoView;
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

async function pickItem(user) {
  await user.click(screen.getByPlaceholderText(SEARCH_BOX));
  await user.click(await screen.findByRole('option', { name: /^Brake Pad/ }));
  await screen.findByLabelText('Qty of line 1');
}

const key = (name) => fireEvent.keyDown(window, { key: name });
const saveButton = () => screen.getByRole('button', { name: 'Save' });
const lastPreviewBody = () => billApi.preview.mock.calls.at(-1)[0];

describe('NewBillPage keys', () => {
  it('F2, F3 and F4 put the cursor in the item search, the customer choice and Round Off', async () => {
    await renderPage();

    key('F4');
    expect(screen.getByLabelText('Round Off')).toHaveFocus();
    key('F3');
    expect(screen.getByRole('radio', { name: 'Cash Bill' })).toHaveFocus();
    key('F2');
    expect(screen.getByPlaceholderText(SEARCH_BOX)).toHaveFocus();
  });

  it('on a Party Bill with no party F2 and F3 both go to the party picker', async () => {
    const user = await renderPage();
    await user.click(screen.getByRole('radio', { name: 'Party Bill' }));
    expect(document.getElementById('bill-customer')).toBeInTheDocument();

    act(() => screen.getByLabelText('Date').focus());
    key('F2');
    expect(document.getElementById('bill-customer')).toHaveFocus();
    await waitFor(() => expect(partyApi.list).toHaveBeenCalledTimes(1)); // the picker opens its list when it gets the cursor

    act(() => screen.getByLabelText('Date').focus());
    key('F3');
    expect(document.getElementById('bill-customer')).toHaveFocus();
    await waitFor(() => expect(partyApi.list).toHaveBeenCalledTimes(2));
  });

  it('F8 saves, and is ignored while a save runs or a popup is open', async () => {
    const user = await renderPage();
    key('F8'); // nothing on the bill yet
    expect(billApi.create).not.toHaveBeenCalled();

    await pickItem(user);
    await waitFor(() => expect(saveButton()).toBeEnabled());

    const slow = deferred();
    billApi.create.mockReturnValueOnce(slow.promise);
    key('F8');
    key('F8'); // the first save is still running
    expect(billApi.create).toHaveBeenCalledTimes(1);
    slow.resolve({ id: 5, billNo: 'C-1001' });
    expect(await screen.findByText('Bill C-1001 saved')).toBeInTheDocument();

    await pickItem(user);
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(await screen.findByRole('dialog', { name: 'Clear this bill?' })).toBeInTheDocument();
    key('F8'); // the popup keeps the keys
    expect(billApi.create).toHaveBeenCalledTimes(1);
  });

  it('F9 asks before clearing, and Esc closes the question without leaving the page', async () => {
    const user = await renderPage();
    key('F9');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await pickItem(user);
    key('F9');
    const dialog = await screen.findByRole('dialog', { name: 'Clear this bill?' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(screen.getByLabelText('Qty of line 1')).toBeInTheDocument();

    key('F9');
    await user.click(within(await screen.findByRole('dialog', { name: 'Clear this bill?' })).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(screen.queryByLabelText('Qty of line 1')).not.toBeInTheDocument());
  });

  it('scrolls a new line into view, and Esc closes an open item list without leaving the page', async () => {
    const user = await renderPage();
    await pickItem(user);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });

    await user.click(screen.getByPlaceholderText(SEARCH_BOX));
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Next bill no.')).toBeInTheDocument();
    expect(screen.queryByText('Home screen')).not.toBeInTheDocument();
  });

  it('F8 while a price box is still being typed in asks the pricing question and does not save', async () => {
    const user = await renderPage();
    await pickItem(user);
    await waitFor(() => expect(saveButton()).toBeEnabled());

    const mrp = screen.getByLabelText('MRP of line 1');
    await user.click(mrp);
    fireEvent.change(mrp, { target: { value: '550' } });
    await waitFor(() => expect(lastPreviewBody().lines[0].mrp).toBe(550));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(mrp).toHaveFocus();

    key('F8');
    expect(await screen.findByRole('dialog', { name: 'Change MRP' })).toBeInTheDocument();
    expect(billApi.create).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'This Bill Only' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    key('F8');
    await waitFor(() => expect(billApi.create).toHaveBeenCalledTimes(1));
    expect(billApi.create.mock.calls[0][0].lines[0].mrp).toBe(550);
  });
});
