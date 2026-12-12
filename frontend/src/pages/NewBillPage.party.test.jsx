import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import {
  bikeApi, billApi, categoryApi, itemApi, partyApi, pricingApi, settingsApi, setupApi, shopApi,
} from '../api/endpoints';
import { ToastProvider } from '../components/ui/Toast';
import { todayIso } from '../lib/format';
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
const CHAIN_SET = { id: 12, name: 'Chain Set', unit: 'Box', itemType: 'NET_RATE', defaultRate: 923.4 };
const CASH_QUOTES = {
  11: { itemId: 11, itemType: 'MRP', mrp: 500, discountPercent: 10, rate: 450, source: 'ITEM_DEFAULT' },
  12: { itemId: 12, itemType: 'NET_RATE', mrp: null, discountPercent: null, rate: 923.4, source: 'ITEM_DEFAULT' },
};
// Two parties have their own prices for Brake Pad; the others use the item's default.
const PARTY_QUOTES = {
  7: { 11: { itemId: 11, itemType: 'MRP', mrp: 500, discountPercent: 20, rate: 400, source: 'PARTY_OVERRIDE' } },
  8: { 11: { itemId: 11, itemType: 'MRP', mrp: 500, discountPercent: 25, rate: 375, source: 'PARTY_OVERRIDE' } },
};
const PARTIES = {
  7: { id: 7, name: 'Ramesh Motors', city: 'Ludhiana', currentBalance: 200, deleted: false },
  8: { id: 8, name: 'Mehta Tyres', city: 'Jalandhar', currentBalance: 0, deleted: false },
  9: { id: 9, name: 'Advance Traders', city: 'Amritsar', currentBalance: -917, deleted: false },
  5: { id: 5, name: 'Gone Party', city: null, currentBalance: 0, deleted: true },
};
const SETTINGS = { defaultBillType: 'CASH', defaultFocusField: 'item_search', defaultPrinter: '', dateFormat: 'DD-MM-YYYY', theme: 'light' };
const SEARCH_BOX = 'Search an item by name';

/** A stand-in for the server: it prices a body the simple way, with the party's balance on a Party Bill. */
function previewAnswer(body) {
  const lines = body.lines.map((line, index) => {
    const rate = line.netRate ?? (line.mrp * (100 - line.discountPercent)) / 100;
    return { itemId: line.itemId, itemName: 'x', unit: 'Pcs', itemType: line.netRate == null ? 'MRP' : 'NET_RATE', mrp: line.mrp ?? null, discountPercent: line.discountPercent ?? null, rate, qty: line.qty, amount: rate * line.qty, lineNo: index + 1 };
  });
  const net = lines.reduce((sum, line) => sum + line.amount, 0);
  const roundOff = body.roundOff ?? 0;
  const grandTotal = net + roundOff;
  const previousBalance = body.billType === 'PARTY' && body.partyId != null ? PARTIES[body.partyId].currentBalance : null;
  return {
    lines,
    totals: { lineCount: lines.length, totalQty: lines.reduce((sum, line) => sum + line.qty, 0), totalMrp: net, totalDiscount: 0, netAmount: net, autoRoundOff: 0, roundOff, grandTotal },
    previousBalance,
    totalDue: previousBalance === null ? null : previousBalance + grandTotal,
  };
}

beforeEach(() => {
  setupApi.status.mockReset().mockResolvedValue({ setupComplete: true });
  settingsApi.get.mockReset().mockResolvedValue(SETTINGS);
  shopApi.get.mockReset().mockResolvedValue({ shopName: 'Test Shop' });
  billApi.nextNumber.mockReset().mockImplementation(async (billType) => ({ billType, billNo: billType === 'PARTY' ? 'P-2001' : 'C-1001' }));
  billApi.preview.mockReset().mockImplementation(async (body) => previewAnswer(body));
  billApi.create.mockReset().mockResolvedValue({ id: 5, billNo: 'P-2001' });
  pricingApi.quote.mockReset().mockImplementation(async ({ itemId, customer, partyId }) => (
    (customer === 'PARTY' && PARTY_QUOTES[partyId]?.[itemId]) || CASH_QUOTES[itemId]
  ));
  pricingApi.savePermanent.mockReset();
  itemApi.list.mockReset().mockResolvedValue({ content: [BRAKE_PAD, CHAIN_SET], page: 0, size: 8, totalElements: 2, totalPages: 1 });
  itemApi.create.mockReset();
  partyApi.list.mockReset().mockImplementation(async ({ q } = {}) => {
    const content = Object.values(PARTIES).filter((p) => !p.deleted && (!q || p.name.toLowerCase().includes(q.toLowerCase())));
    return { content, page: 0, size: 8, totalElements: content.length, totalPages: 1 };
  });
  partyApi.get.mockReset().mockImplementation(async (id) => {
    if (!PARTIES[id]) throw new ApiError({ status: 404, code: 'NOT_FOUND', message: `Party ${id} not found`, fieldErrors: [] });
    return PARTIES[id];
  });
  categoryApi.list.mockReset().mockResolvedValue([]);
  bikeApi.list.mockReset().mockResolvedValue([]);
});

async function renderPage(entry = '/bills/new', settings = SETTINGS, firstNumber = 'C-1001') {
  settingsApi.get.mockResolvedValue(settings);
  render(
    <MemoryRouter initialEntries={[entry]}>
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
  await screen.findByDisplayValue(firstNumber);
  return userEvent.setup();
}

async function pickItem(user, name) {
  await user.click(screen.getByPlaceholderText(SEARCH_BOX));
  await user.click(await screen.findByRole('option', { name: new RegExp(`^${name}`) }));
}

async function pickParty(user, name) {
  await user.click(screen.getByLabelText('Customer'));
  await user.click(await screen.findByRole('option', { name: new RegExp(`^${name}`) }));
}

const lastPreviewBody = () => billApi.preview.mock.calls.at(-1)[0];
const saveButton = () => screen.getByRole('button', { name: 'Save' });
const radio = (name) => screen.getByRole('radio', { name });
const valueOf = (label) => screen.getByText(label).nextElementSibling;
const customerDialog = () => screen.findByRole('dialog', { name: 'Change customer' });
const choose = async (user, name) => user.click(within(await customerDialog()).getByRole('button', { name }));

describe('NewBillPage Party Bill', () => {
  it('shows the party picker on a Party Bill, and the item search and Add New Item wait for a party', async () => {
    const user = await renderPage();
    expect(screen.getByLabelText('Customer')).toHaveValue('Cash');
    expect(screen.getByLabelText('Customer')).toHaveAttribute('readonly');

    await user.click(radio('Party Bill'));
    await screen.findByDisplayValue('P-2001');
    expect(screen.getByLabelText('Customer')).not.toHaveAttribute('readonly');
    expect(screen.getByLabelText('Customer')).toHaveValue('');
    expect(screen.getByPlaceholderText(SEARCH_BOX)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add New Item' })).toBeDisabled();

    await pickParty(user, 'Ramesh Motors');
    expect(screen.getByLabelText('Customer')).toHaveValue('Ramesh Motors');
    expect(screen.getByPlaceholderText(SEARCH_BOX)).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Add New Item' })).toBeEnabled();
    await waitFor(() => expect(screen.getByPlaceholderText(SEARCH_BOX)).toHaveFocus());
  });

  it('sends no preview until a party is chosen, and the first one carries the partyId', async () => {
    const user = await renderPage();
    await user.click(radio('Party Bill'));
    await screen.findByDisplayValue('P-2001');
    const before = billApi.preview.mock.calls.length;

    await new Promise((resolve) => { setTimeout(resolve, 400); });
    expect(billApi.preview.mock.calls.length).toBe(before);

    await pickParty(user, 'Ramesh Motors');
    await waitFor(() => expect(billApi.preview.mock.calls.length).toBeGreaterThan(before));
    expect(lastPreviewBody()).toMatchObject({ billType: 'PARTY', partyId: 7 });
  });

  it('shows Previous Balance and Total Due from the preview on a Party Bill, and not on a Cash Bill', async () => {
    const user = await renderPage();
    expect(screen.queryByText('Previous Balance')).not.toBeInTheDocument();
    expect(screen.queryByText('Total Due')).not.toBeInTheDocument();

    await user.click(radio('Party Bill'));
    await pickParty(user, 'Ramesh Motors');
    await pickItem(user, 'Brake Pad'); // this party's price: 20% off, so 400

    await waitFor(() => expect(valueOf('Previous Balance')).toHaveTextContent('₹200.00'));
    expect(valueOf('Grand Total')).toHaveTextContent('₹400.00');
    expect(valueOf('Total Due')).toHaveTextContent('₹600.00');
  });

  it('a negative balance reads Advance / Credit', async () => {
    const user = await renderPage();
    await user.click(radio('Party Bill'));
    await pickParty(user, 'Advance Traders');
    await pickItem(user, 'Brake Pad'); // no price of its own for this party: the default, 450

    await waitFor(() => expect(valueOf('Previous Balance')).toHaveTextContent('₹917.00'));
    expect(valueOf('Previous Balance')).toHaveTextContent('Advance / Credit');
    expect(valueOf('Total Due')).toHaveTextContent('₹467.00');
    expect(valueOf('Total Due')).toHaveTextContent('Advance / Credit');
  });

  it('?partyId= selects that party and a Party Bill', async () => {
    await renderPage('/bills/new?partyId=7', SETTINGS, 'P-2001');

    expect(partyApi.get).toHaveBeenCalledWith(7);
    expect(radio('Party Bill')).toBeChecked();
    expect(screen.getByLabelText('Customer')).toHaveValue('Ramesh Motors');
    expect(screen.getByPlaceholderText(SEARCH_BOX)).toBeEnabled();
    expect(screen.queryByText(/not available/)).not.toBeInTheDocument();
  });

  it('an unknown or deleted party in the link shows a message, and the Settings default is used', async () => {
    await renderPage('/bills/new?partyId=999');
    expect(await screen.findByText(/not available/)).toBeInTheDocument();
    expect(radio('Cash Bill')).toBeChecked();
    expect(screen.getByLabelText('Customer')).toHaveValue('Cash');
    cleanup();

    await renderPage('/bills/new?partyId=5', { ...SETTINGS, defaultBillType: 'PARTY' }, 'P-2001');
    expect(await screen.findByText(/not available/)).toBeInTheDocument();
    expect(radio('Party Bill')).toBeChecked();
    expect(screen.getByLabelText('Customer')).toHaveValue('');
  });

  it('Cash to Party with lines keeps the lines, asks when a party is picked, and Cancel leaves the party empty', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');

    await user.click(radio('Party Bill'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('MRP of line 1')).toHaveValue('500');
    expect(screen.getByLabelText('Customer')).toHaveValue('');
    expect(saveButton()).toBeDisabled();

    await pickParty(user, 'Ramesh Motors');
    const dialog = await customerDialog();
    expect(dialog).toHaveTextContent('changes from Cash to Ramesh Motors');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(radio('Party Bill')).toBeChecked();
    expect(screen.getByLabelText('Customer')).toHaveValue('');
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('10');
    expect(saveButton()).toBeDisabled();
  });

  it('Reload prices asks for the new customer, and Keep current prices leaves every price as it is', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');
    await user.click(radio('Party Bill'));

    await pickParty(user, 'Ramesh Motors');
    await choose(user, 'Keep current prices');
    expect(screen.getByLabelText('Customer')).toHaveValue('Ramesh Motors');
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('10');
    expect(pricingApi.quote).toHaveBeenCalledTimes(1); // the pick only

    await pickParty(user, 'Mehta Tyres');
    await choose(user, 'Reload prices');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(pricingApi.quote).toHaveBeenLastCalledWith({ itemId: 11, customer: 'PARTY', partyId: 8 });
    expect(screen.getByLabelText('Customer')).toHaveValue('Mehta Tyres');
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('25');
    await waitFor(() => expect(lastPreviewBody()).toMatchObject({ billType: 'PARTY', partyId: 8 }));
    expect(lastPreviewBody().lines[0]).toMatchObject({ itemId: 11, qty: 1, mrp: 500, discountPercent: 25 });
  });

  it('Party to Cash with lines asks first, and Cancel keeps the Party Bill', async () => {
    const user = await renderPage('/bills/new?partyId=7', SETTINGS, 'P-2001');
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('20');

    await user.click(radio('Cash Bill'));
    expect(await customerDialog()).toHaveTextContent('changes from Ramesh Motors to Cash');
    await choose(user, 'Cancel');
    expect(radio('Party Bill')).toBeChecked();
    expect(screen.getByLabelText('Customer')).toHaveValue('Ramesh Motors');

    await user.click(radio('Cash Bill'));
    await choose(user, 'Reload prices');
    await waitFor(() => expect(radio('Cash Bill')).toBeChecked());
    expect(screen.getByLabelText('Customer')).toHaveValue('Cash');
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('10');
    expect(pricingApi.quote).toHaveBeenLastCalledWith({ itemId: 11, customer: 'CASH' });
  });

  it('Save on a Party Bill sends the billType and the partyId, then starts again from the Settings default', async () => {
    const user = await renderPage();
    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 1');
    await user.click(radio('Party Bill'));
    await waitFor(() => expect(saveButton()).toBeDisabled());

    await pickParty(user, 'Ramesh Motors');
    await choose(user, 'Keep current prices');
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(saveButton());

    await screen.findByText('Bill P-2001 saved');
    expect(billApi.create).toHaveBeenCalledWith({
      billType: 'PARTY',
      partyId: 7,
      billDate: todayIso(),
      roundOff: null,
      lines: [{ itemId: 11, qty: 1, mrp: 500, discountPercent: 10 }],
    });
    await screen.findByText('Search for an item above to start the bill');
    await waitFor(() => expect(radio('Cash Bill')).toBeChecked());
    expect(screen.getByLabelText('Customer')).toHaveValue('Cash');
    await screen.findByDisplayValue('C-1001');
  });

  it('a saved-price change on a Party Bill is written for that party', async () => {
    const user = await renderPage('/bills/new?partyId=7', SETTINGS, 'P-2001');
    await pickItem(user, 'Brake Pad');
    const discount = await screen.findByLabelText('Discount % of line 1');
    pricingApi.savePermanent.mockResolvedValue({ itemId: 11, itemType: 'MRP', mrp: 500, discountPercent: 25, rate: 375, source: 'PARTY_OVERRIDE' });

    fireEvent.change(discount, { target: { value: '25' } });
    fireEvent.blur(discount, { relatedTarget: null });
    const dialog = await screen.findByRole('dialog', { name: 'Change Discount' });
    expect(dialog).toHaveTextContent('Save Permanently stores this as the Party discount for this item.');
    await user.click(within(dialog).getByRole('button', { name: 'Save Permanently' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(pricingApi.savePermanent).toHaveBeenCalledWith({
      itemId: 11, customer: 'PARTY', partyId: 7, field: 'DISCOUNT_PERCENT', newValue: 25,
    });
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('25');
  });

  it('Settings can start a Party Bill with the cursor in the party picker', async () => {
    await renderPage('/bills/new', { ...SETTINGS, defaultBillType: 'PARTY', defaultFocusField: 'customer' }, 'P-2001');

    expect(radio('Party Bill')).toBeChecked();
    expect(screen.getByLabelText('Customer')).toHaveFocus();
    expect(screen.getByPlaceholderText(SEARCH_BOX)).toBeDisabled();
  });
});
