import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import {
  bikeApi, billApi, categoryApi, itemApi, partyApi, pricingApi, settingsApi, setupApi, shopApi,
} from '../api/endpoints';
import { ToastProvider } from '../components/ui/Toast';
import { PageTitleProvider, usePageTitleState } from '../layout/PageTitle';
import { AppStateProvider } from '../state/AppState';
import { LeaveGuardProvider } from '../state/LeaveGuard';
import NewBillPage from './NewBillPage';

vi.mock('../api/endpoints', () => ({
  billApi: {
    get: vi.fn(), update: vi.fn(), restore: vi.fn(), remove: vi.fn(), preview: vi.fn(), nextNumber: vi.fn(), create: vi.fn(),
  },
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
// Mehta Tyres has its own price for Brake Pad; every other customer uses the item's default.
const PARTY_QUOTES = {
  8: { 11: { itemId: 11, itemType: 'MRP', mrp: 500, discountPercent: 25, rate: 375, source: 'PARTY_OVERRIDE' } },
};
const PARTIES = {
  7: { id: 7, name: 'Ramesh Motors', city: 'Ludhiana', currentBalance: 200, deleted: false },
  8: { id: 8, name: 'Mehta Tyres', city: 'Jalandhar', currentBalance: 0, deleted: false },
  9: { id: 9, name: 'Gone Party', city: null, currentBalance: 0, deleted: true },
};
const SETTINGS = { defaultBillType: 'CASH', defaultFocusField: 'item_search', defaultPrinter: '', dateFormat: 'DD-MM-YYYY', theme: 'light' };
const SEARCH_BOX = 'Search an item by name';

const EDITABLE = { canEdit: true, canDelete: true, canRestore: false, blockedReason: null };
const SAVED_LINES = [
  { lineNo: 1, itemId: 11, itemName: 'Brake Pad', unit: 'Pcs', itemType: 'MRP', mrp: 500, discountPercent: 10, rate: 450, qty: 2, amount: 900 },
  { lineNo: 2, itemId: 12, itemName: 'Chain Set', unit: 'Box', itemType: 'NET_RATE', mrp: null, discountPercent: null, rate: 923.4, qty: 1, amount: 923.4 },
];
// The server's answer for GET /api/bills/{id}; its Round Off is the automatic one of the stand-in below.
const savedBill = (changes = {}) => ({
  id: 7,
  billNo: 'C-1250',
  billType: 'CASH',
  partyId: null,
  partyName: null,
  billDate: '2026-12-01',
  lines: SAVED_LINES,
  netAmount: 1823.4,
  roundOff: -0.4,
  grandTotal: 1823,
  previousBalance: null,
  totalDue: null,
  edited: false,
  lastEditedAt: null,
  deleted: false,
  deletedAt: null,
  actions: EDITABLE,
  ...changes,
});
const withoutItem = (line) => ({ ...line, itemId: null }); // the Item of this saved line was deleted later
const notFound = (what) => new ApiError({ status: 404, code: 'NOT_FOUND', message: `${what} not found`, fieldErrors: [] });

let BILLS = {};

const AUTO_ROUND_OFF = -0.4;

/** A stand-in for the server: it prices a body the simple way, with the party's balance on a Party Bill. */
function previewAnswer(body) {
  let net = 0;
  let totalQty = 0;
  const lines = body.lines.map((line, index) => {
    const rate = line.netRate ?? (line.mrp * (100 - line.discountPercent)) / 100;
    net += rate * line.qty;
    totalQty += line.qty;
    return { itemId: line.itemId ?? null, itemName: 'x', unit: 'Pcs', itemType: line.netRate == null ? 'MRP' : 'NET_RATE', mrp: line.mrp ?? null, discountPercent: line.discountPercent ?? null, rate, qty: line.qty, amount: rate * line.qty, lineNo: index + 1 };
  });
  const roundOff = body.roundOff ?? AUTO_ROUND_OFF;
  const previousBalance = body.billType === 'PARTY' && body.partyId != null ? PARTIES[body.partyId].currentBalance : null;
  return {
    lines,
    totals: { lineCount: lines.length, totalQty, totalMrp: net, totalDiscount: 0, netAmount: net, autoRoundOff: AUTO_ROUND_OFF, roundOff, grandTotal: net + roundOff },
    previousBalance,
    totalDue: previousBalance === null ? null : previousBalance + net + roundOff,
  };
}

beforeEach(() => {
  BILLS = { 7: savedBill() };
  setupApi.status.mockReset().mockResolvedValue({ setupComplete: true });
  settingsApi.get.mockReset().mockResolvedValue(SETTINGS);
  shopApi.get.mockReset().mockResolvedValue({ shopName: 'Test Shop' });
  billApi.get.mockReset().mockImplementation(async (id) => {
    if (!BILLS[id]) throw notFound('Bill');
    return JSON.parse(JSON.stringify(BILLS[id]));
  });
  billApi.update.mockReset().mockImplementation(async (id) => ({ ...BILLS[id], edited: true }));
  billApi.restore.mockReset();
  billApi.remove.mockReset();
  billApi.create.mockReset();
  billApi.nextNumber.mockReset().mockResolvedValue({ billType: 'CASH', billNo: 'C-1001' });
  billApi.preview.mockReset().mockImplementation(async (body) => previewAnswer(body));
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
    if (!PARTIES[id]) throw notFound('Party');
    return PARTIES[id];
  });
  categoryApi.list.mockReset().mockResolvedValue([]);
  bikeApi.list.mockReset().mockResolvedValue([]);
});

/** Shows the header text that a page sets with usePageTitle (the real header is part of the app shell). */
function TitleProbe() {
  const { override } = usePageTitleState();
  return (
    <>
      <div data-testid="header-title">{override?.title ?? ''}</div>
      <div data-testid="header-subtitle">{override?.subtitle ?? ''}</div>
    </>
  );
}

function renderEdit(entries = ['/bills/7/edit'], initialIndex = entries.length - 1) {
  render(
    <MemoryRouter initialEntries={entries} initialIndex={initialIndex}>
      <ToastProvider>
        <AppStateProvider>
          <PageTitleProvider>
            <TitleProbe />
            <LeaveGuardProvider>
              <Routes>
                <Route path="/bills/:id/edit" element={<NewBillPage />} />
                <Route path="/" element={<div>Home screen</div>} />
                <Route path="/parties/3" element={<div>Party page</div>} />
              </Routes>
            </LeaveGuardProvider>
          </PageTitleProvider>
        </AppStateProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

/** Opens the bill and waits until its form and its first preview are on screen. */
async function openBill(entries, initialIndex) {
  const user = renderEdit(entries, initialIndex);
  await screen.findByLabelText('Qty of line 1');
  await waitFor(() => expect(saveButton()).toBeEnabled());
  return user;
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
const typeInto = (label, text) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
const customerDialog = () => screen.findByRole('dialog', { name: 'Change customer' });
const choose = async (user, name) => user.click(within(await customerDialog()).getByRole('button', { name }));

describe('NewBillPage in edit mode', () => {
  it('loads the bill and fills the form: title, its own number, date, saved names and prices', async () => {
    await openBill();

    await waitFor(() => expect(screen.getByTestId('header-title')).toHaveTextContent('Edit Bill — C-1250'));
    expect(screen.getByTestId('header-subtitle')).toHaveTextContent('Change a saved bill');
    expect(billApi.get).toHaveBeenCalledTimes(1);
    expect(billApi.get.mock.calls[0][0]).toBe('7');
    expect(screen.getByLabelText('Bill no.')).toHaveValue('C-1250');
    expect(screen.queryByText('Next bill no.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-01');
    expect(radio('Cash Bill')).toBeChecked();
    expect(screen.getByLabelText('Customer')).toHaveValue('Cash');

    expect(screen.getByTitle('Brake Pad')).toHaveTextContent('Brake Pad'); // the name cell; the open item list shows the name too
    expect(screen.getByTitle('Chain Set')).toHaveTextContent('Chain Set');
    expect(screen.getByLabelText('MRP of line 1')).toHaveValue('500');
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('10');
    expect(screen.getByLabelText('Qty of line 1')).toHaveValue('2');
    expect(screen.getByLabelText('Net Rate of line 2')).toHaveValue('923.4');
    expect(screen.getByLabelText('Qty of line 2')).toHaveValue('1');

    expect(billApi.nextNumber).not.toHaveBeenCalled();
    expect(billApi.preview.mock.calls[0][0]).toMatchObject({ billId: 7, billType: 'CASH', partyId: null });

    expect(screen.getByLabelText('Qty of line 1')).toHaveFocus(); // the cursor starts on the first line,
    expect(screen.queryByRole('option')).not.toBeInTheDocument(); // and no item list covers the lines
  });

  it('sends the saved lines with keepLineNo and no itemId, in the preview and in the save, and a line added during the edit with its itemId', async () => {
    const user = await openBill();
    expect(lastPreviewBody().lines).toEqual([
      { keepLineNo: 1, qty: 2, mrp: 500, discountPercent: 10 },
      { keepLineNo: 2, qty: 1, netRate: 923.4 },
    ]);

    await pickItem(user, 'Brake Pad');
    await screen.findByLabelText('Qty of line 3');
    await waitFor(() => expect(lastPreviewBody().lines).toHaveLength(3));
    const lines = [
      { keepLineNo: 1, qty: 2, mrp: 500, discountPercent: 10 },
      { keepLineNo: 2, qty: 1, netRate: 923.4 },
      { itemId: 11, qty: 1, mrp: 500, discountPercent: 10 },
    ];
    expect(lastPreviewBody()).toMatchObject({ billId: 7 });
    expect(lastPreviewBody().lines).toEqual(lines);

    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(saveButton());
    await waitFor(() => expect(billApi.update).toHaveBeenCalledTimes(1));
    const [id, body] = billApi.update.mock.calls[0];
    expect(id).toBe(7);
    expect(body.lines).toEqual(lines);
    expect(body.lines[0]).not.toHaveProperty('itemId');
    expect(body.lines[2]).not.toHaveProperty('keepLineNo');
    expect(body).not.toHaveProperty('billId');
  });

  it('a line whose Item was deleted loads with its saved name and prices, and saves', async () => {
    BILLS[7] = savedBill({ lines: [withoutItem(SAVED_LINES[0]), SAVED_LINES[1]] });
    const user = await openBill();

    expect(screen.getByTitle('Brake Pad')).toHaveTextContent('Brake Pad');
    expect(screen.getByLabelText('MRP of line 1')).toHaveValue('500');
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('10');
    expect(lastPreviewBody().lines[0]).toEqual({ keepLineNo: 1, qty: 2, mrp: 500, discountPercent: 10 });

    await user.click(saveButton());
    await waitFor(() => expect(billApi.update).toHaveBeenCalledTimes(1));
    expect(billApi.update.mock.calls[0][1].lines[0]).toEqual({ keepLineNo: 1, qty: 2, mrp: 500, discountPercent: 10 });
  });

  it('a deleted bill shows the blocked panel with Restore and no form, and Restore brings the form back', async () => {
    BILLS[7] = savedBill({ deleted: true, deletedAt: '2026-12-02T10:00:00', actions: { canEdit: false, canDelete: false, canRestore: true, blockedReason: null } });
    billApi.restore.mockImplementation(async (id) => {
      BILLS[id] = savedBill();
      return BILLS[id];
    });
    const user = renderEdit();

    expect(await screen.findByText('This bill is deleted. Restore it to edit it.')).toBeInTheDocument();
    expect(screen.getByText('Bill C-1250')).toBeInTheDocument();
    expect(screen.getByText('Deleted')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Qty of line 1')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(billApi.preview).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Restore Bill C-1250' }));
    expect(await screen.findByLabelText('Qty of line 1')).toHaveValue('2');
    expect(billApi.restore).toHaveBeenCalledWith(7);
    expect(billApi.get).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('This bill is deleted. Restore it to edit it.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Bill no.')).toHaveValue('C-1250');
  });

  it("a bill the server marks not editable for another reason shows the server's reason and a Back button", async () => {
    const reason = 'The party is deleted. Restore the party first.';
    BILLS[7] = savedBill({ billType: 'PARTY', partyId: 9, partyName: 'Gone Party', actions: { canEdit: false, canDelete: false, canRestore: false, blockedReason: reason } });
    const user = renderEdit();

    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.getByText('Bill C-1250')).toBeInTheDocument();
    expect(screen.queryByLabelText('Qty of line 1')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Restore/ })).not.toBeInTheDocument();
    expect(billApi.preview).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Home screen')).toBeInTheDocument();
    cleanup();

    BILLS[7] = savedBill({ billType: 'PARTY', partyId: 9, partyName: 'Gone Party', deleted: true, actions: { canEdit: false, canDelete: false, canRestore: false, blockedReason: reason } });
    renderEdit();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore Bill C-1250' })).toBeDisabled();
  });

  it('a missing bill shows This bill does not exist and a Back button, and another failure can be tried again', async () => {
    const user = renderEdit(['/bills/999999/edit']);
    expect(await screen.findByText('This bill does not exist.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Qty of line 1')).not.toBeInTheDocument();
    expect(billApi.preview).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Home screen')).toBeInTheDocument();
    cleanup();

    billApi.get.mockRejectedValueOnce(new ApiError({ status: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong', fieldErrors: [] }));
    const again = renderEdit();
    expect(await screen.findByText('Could not load this')).toBeInTheDocument();
    expect(screen.queryByText('This bill does not exist.')).not.toBeInTheDocument();
    await again.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Qty of line 1')).toHaveValue('2');
  });

  it('Save calls billApi.update with the bill id and the full body, and shows Bill C-1250 updated', async () => {
    const user = await openBill();
    typeInto('Qty of line 1', '3');
    typeInto('Date', '2026-12-05');
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(saveButton());

    expect(await screen.findByText('Bill C-1250 updated')).toBeInTheDocument();
    expect(billApi.update).toHaveBeenCalledTimes(1);
    expect(billApi.update).toHaveBeenCalledWith(7, {
      billType: 'CASH',
      partyId: null,
      billDate: '2026-12-05',
      roundOff: null,
      lines: [
        { keepLineNo: 1, qty: 3, mrp: 500, discountPercent: 10 },
        { keepLineNo: 2, qty: 1, netRate: 923.4 },
      ],
    });
    expect(billApi.create).not.toHaveBeenCalled();
  });

  it('Save returns with navigate(-1) when the page was opened from inside the app, and to Home when it was opened by address', async () => {
    const inside = await openBill(['/parties/3', '/bills/7/edit']);
    await inside.click(saveButton());
    expect(await screen.findByText('Party page')).toBeInTheDocument();
    expect(screen.queryByText('Home screen')).not.toBeInTheDocument();
    cleanup();
    billApi.update.mockClear();

    const byAddress = await openBill(['/bills/7/edit']);
    await byAddress.click(saveButton());
    expect(await screen.findByText('Home screen')).toBeInTheDocument();
    expect(screen.queryByText('Party page')).not.toBeInTheDocument();
    expect(billApi.update).toHaveBeenCalledTimes(1);
  });

  it('a bill saved with the automatic Round Off starts automatic, and one saved with a manual value starts manual', async () => {
    const user = await openBill();
    expect(screen.getByLabelText('Round Off')).toHaveValue('-0.40');
    expect(screen.getByRole('button', { name: 'Auto' })).toBeDisabled();
    expect(billApi.preview.mock.calls.every(([body]) => body.roundOff === null)).toBe(true);
    await user.click(saveButton());
    await waitFor(() => expect(billApi.update).toHaveBeenCalledTimes(1));
    expect(billApi.update.mock.calls[0][1].roundOff).toBeNull();
    cleanup();
    billApi.update.mockClear();
    billApi.preview.mockClear();

    BILLS[7] = savedBill({ roundOff: 0, grandTotal: 1823.4 });
    const manual = await openBill();
    await waitFor(() => expect(screen.getByLabelText('Round Off')).toHaveValue('0.00'));
    expect(screen.getByRole('button', { name: 'Auto' })).toBeEnabled();
    await waitFor(() => expect(lastPreviewBody().roundOff).toBe(0));
    await waitFor(() => expect(saveButton()).toBeEnabled());

    await manual.click(screen.getByRole('button', { name: 'Cancel' })); // taking over the saved value is not a change
    expect(await screen.findByText('Home screen')).toBeInTheDocument();
    cleanup();

    const again = await openBill();
    await waitFor(() => expect(screen.getByLabelText('Round Off')).toHaveValue('0.00'));
    await waitFor(() => expect(lastPreviewBody().roundOff).toBe(0));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await again.click(saveButton());
    await waitFor(() => expect(billApi.update).toHaveBeenCalledTimes(1));
    expect(billApi.update.mock.calls[0][1].roundOff).toBe(0);
  });

  it('Cancel and Undo changes ask only after a change, and Undo changes restores the loaded values', async () => {
    const user = await openBill();

    await user.click(screen.getByRole('button', { name: 'Undo changes' })); // nothing changed: no question
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    typeInto('Qty of line 1', '5');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    const leaving = await screen.findByRole('dialog', { name: 'Leave this bill?' });
    await user.click(within(leaving).getByRole('button', { name: 'Stay' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Qty of line 1')).toHaveValue('5');
    expect(screen.queryByText('Home screen')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo changes' }));
    const undoing = await screen.findByRole('dialog', { name: 'Undo your changes?' });
    expect(undoing).toHaveTextContent('The bill goes back to the way it was when you opened it.');
    await user.click(within(undoing).getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Qty of line 1')).toHaveValue('5');

    await user.click(screen.getByRole('button', { name: 'Undo changes' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Undo your changes?' })).getByRole('button', { name: 'Undo changes' }));
    await waitFor(() => expect(screen.getByLabelText('Qty of line 1')).toHaveValue('2'));
    await waitFor(() => expect(screen.getByLabelText('Qty of line 1')).toHaveFocus());
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    await waitFor(() => expect(lastPreviewBody().lines[0]).toEqual({ keepLineNo: 1, qty: 2, mrp: 500, discountPercent: 10 }));

    await user.click(screen.getByRole('button', { name: 'Cancel' })); // back to the loaded bill: nothing to lose
    expect(await screen.findByText('Home screen')).toBeInTheDocument();
  });

  it('the popup works on a kept line, and Save Permanently is unavailable when its Item was deleted', async () => {
    const user = await openBill();

    typeInto('MRP of line 1', '550');
    fireEvent.keyDown(screen.getByLabelText('MRP of line 1'), { key: 'Enter' });
    const mrpDialog = await screen.findByRole('dialog', { name: 'Change MRP' });
    await user.click(within(mrpDialog).getByRole('button', { name: 'This Bill Only' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(lastPreviewBody().lines[0]).toEqual({ keepLineNo: 1, qty: 2, mrp: 550, discountPercent: 10 }));
    expect(pricingApi.savePermanent).not.toHaveBeenCalled();

    pricingApi.savePermanent.mockResolvedValue({ itemId: 11, itemType: 'MRP', mrp: 550, discountPercent: 15, rate: 467.5, source: 'ITEM_DEFAULT' });
    const discount = screen.getByLabelText('Discount % of line 1');
    fireEvent.change(discount, { target: { value: '15' } });
    fireEvent.blur(discount, { relatedTarget: null });
    const discountDialog = await screen.findByRole('dialog', { name: 'Change Discount' });
    await user.click(within(discountDialog).getByRole('button', { name: 'Save Permanently' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(pricingApi.savePermanent).toHaveBeenCalledTimes(1);
    expect(pricingApi.savePermanent).toHaveBeenCalledWith({
      itemId: 11, customer: 'CASH', partyId: null, field: 'DISCOUNT_PERCENT', newValue: 15,
    });
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('15');
    expect(billApi.update).not.toHaveBeenCalled(); // the bill itself is not saved by the popup
    cleanup();
    pricingApi.savePermanent.mockClear();

    BILLS[7] = savedBill({ lines: [withoutItem(SAVED_LINES[0]), SAVED_LINES[1]] });
    const deleted = await openBill();
    typeInto('MRP of line 1', '550');
    fireEvent.keyDown(screen.getByLabelText('MRP of line 1'), { key: 'Enter' });
    const noItemDialog = await screen.findByRole('dialog', { name: 'Change MRP' });
    expect(within(noItemDialog).getByRole('button', { name: 'Save Permanently' })).toBeDisabled();
    await deleted.click(within(noItemDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('MRP of line 1')).toHaveValue('500');
    expect(pricingApi.savePermanent).not.toHaveBeenCalled();
  });

  it('changing the party opens the customer dialog, and Reload prices turns a kept line into an ordinary one', async () => {
    BILLS[8] = savedBill({
      id: 8,
      billNo: 'P-2001',
      billType: 'PARTY',
      partyId: 7,
      partyName: 'Ramesh Motors',
      lines: [SAVED_LINES[0], { lineNo: 2, itemId: null, itemName: 'Old Spring', unit: 'Pcs', itemType: 'NET_RATE', mrp: null, discountPercent: null, rate: 76, qty: 3, amount: 228 }],
    });
    const user = await openBill(['/bills/8/edit']);

    expect(radio('Party Bill')).toBeChecked();
    expect(screen.getByLabelText('Customer')).toHaveValue('Ramesh Motors');
    expect(screen.getByLabelText('Bill no.')).toHaveValue('P-2001');
    expect(lastPreviewBody()).toMatchObject({ billId: 8, billType: 'PARTY', partyId: 7 });
    await waitFor(() => expect(valueOf('Previous Balance')).toHaveTextContent('₹200.00'));

    await pickParty(user, 'Mehta Tyres');
    const dialog = await customerDialog();
    expect(dialog).toHaveTextContent('changes from Ramesh Motors to Mehta Tyres');
    expect(dialog).toHaveTextContent('1 line whose item no longer exists keeps its saved price.');
    await user.click(within(dialog).getByRole('button', { name: 'Reload prices' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(pricingApi.quote).toHaveBeenCalledTimes(1);
    expect(pricingApi.quote).toHaveBeenCalledWith({ itemId: 11, customer: 'PARTY', partyId: 8 });
    expect(screen.getByLabelText('Customer')).toHaveValue('Mehta Tyres');
    expect(screen.getByLabelText('Discount % of line 1')).toHaveValue('25');
    await waitFor(() => expect(lastPreviewBody()).toMatchObject({ billId: 8, billType: 'PARTY', partyId: 8 }));
    expect(lastPreviewBody().lines).toEqual([
      { itemId: 11, qty: 2, mrp: 500, discountPercent: 25 },
      { keepLineNo: 2, qty: 3, netRate: 76 },
    ]);
    await waitFor(() => expect(valueOf('Previous Balance')).toHaveTextContent('₹0.00'));

    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.click(saveButton());
    await waitFor(() => expect(billApi.update).toHaveBeenCalledTimes(1));
    expect(billApi.update.mock.calls[0][0]).toBe(8);
    expect(billApi.update.mock.calls[0][1]).toMatchObject({ billType: 'PARTY', partyId: 8 });
  });
});
