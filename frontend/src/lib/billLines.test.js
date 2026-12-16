import { describe, expect, it } from 'vitest';
import {
  applyQuote, formChanged, formFromBill, lineBody, lineFromItem, lineFromSaved, permanentBody, previewBody, pricedChange,
  roundOffBoxText, saveBody,
} from './billLines';

const MRP_QUOTE = { itemId: 11, itemType: 'MRP', mrp: 500, discountPercent: 10, rate: 450, source: 'ITEM_DEFAULT' };
const NET_QUOTE = { itemId: 12, itemType: 'NET_RATE', mrp: null, discountPercent: null, rate: 923.4, source: 'ITEM_DEFAULT' };

describe('lineFromItem', () => {
  it('builds an MRP line and a Net Rate line from their quotes, with Qty 1', () => {
    const mrp = lineFromItem({ id: 11, name: 'Brake Pad', unit: 'Pcs' }, MRP_QUOTE);
    expect(mrp).toMatchObject({
      itemId: 11, keepLineNo: null, name: 'Brake Pad', unit: 'Pcs', itemType: 'MRP',
      mrp: '500', discountPercent: '10', netRate: '', qty: '1',
      base: { mrp: '500', discountPercent: '10', netRate: '' },
    });

    const net = lineFromItem({ id: 12, name: 'Chain Set', unit: 'Box' }, NET_QUOTE);
    expect(net).toMatchObject({
      itemId: 12, keepLineNo: null, name: 'Chain Set', unit: 'Box', itemType: 'NET_RATE',
      mrp: '', discountPercent: '', netRate: '923.4', qty: '1',
      base: { mrp: '', discountPercent: '', netRate: '923.4' },
    });
    expect(net.key).not.toBe(mrp.key);
  });
});

describe('lineFromSaved', () => {
  it('keeps the saved line by number, with its own name, unit and type, even when the Item is gone', () => {
    const kept = lineFromSaved({
      itemId: null, itemName: 'Old Pad', unit: 'Pcs', itemType: 'MRP', mrp: 500, discountPercent: 10, rate: 450,
      qty: 3, amount: 1350, lineNo: 2,
    });
    expect(kept).toMatchObject({
      itemId: null, keepLineNo: 2, name: 'Old Pad', unit: 'Pcs', itemType: 'MRP',
      mrp: '500', discountPercent: '10', netRate: '', qty: '3',
      base: { mrp: '500', discountPercent: '10', netRate: '' },
    });

    const net = lineFromSaved({
      itemId: 12, itemName: 'Chain Set', unit: 'Box', itemType: 'NET_RATE', mrp: null, discountPercent: null, rate: 923.4,
      qty: 1, amount: 923.4, lineNo: 1,
    });
    expect(net).toMatchObject({ itemId: 12, keepLineNo: 1, itemType: 'NET_RATE', mrp: '', discountPercent: '', netRate: '923.4' });
  });
});

describe('lineBody', () => {
  it('sends the right fields for an MRP line, a Net Rate line and a kept line', () => {
    const mrp = { ...lineFromItem({ id: 11, name: 'Brake Pad', unit: 'Pcs' }, MRP_QUOTE), qty: '2' };
    expect(lineBody(mrp)).toEqual({ itemId: 11, qty: 2, mrp: 500, discountPercent: 10 });

    const net = lineFromItem({ id: 12, name: 'Chain Set', unit: 'Box' }, NET_QUOTE);
    expect(lineBody(net)).toEqual({ itemId: 12, qty: 1, netRate: 923.4 });

    const kept = lineFromSaved({
      itemId: null, itemName: 'Old Pad', unit: 'Pcs', itemType: 'MRP', mrp: 500, discountPercent: 10, rate: 450,
      qty: 3, amount: 1350, lineNo: 2,
    });
    const keptBody = lineBody(kept);
    expect(keptBody).toEqual({ keepLineNo: 2, qty: 3, mrp: 500, discountPercent: 10 });
    expect('itemId' in keptBody).toBe(false);
    expect('keepLineNo' in lineBody(mrp)).toBe(false);
  });
});

describe('previewBody and saveBody', () => {
  const line = { ...lineFromItem({ id: 11, name: 'Brake Pad', unit: 'Pcs' }, MRP_QUOTE), qty: '2' };
  const form = (extra) => ({
    billId: null, billType: 'CASH', party: null, billDate: '2026-11-28', lines: [line], roundOffText: '', ...extra,
  });

  it('previewBody sends roundOff null when automatic and the number when manual, and carries billId', () => {
    expect(previewBody(form())).toEqual({
      billId: null, billType: 'CASH', partyId: null,
      lines: [{ itemId: 11, qty: 2, mrp: 500, discountPercent: 10 }], roundOff: null,
    });
    expect(previewBody(form({ roundOffText: '1.60' })).roundOff).toBe(1.6);
    expect(previewBody(form({ roundOffText: '-0.4' })).roundOff).toBe(-0.4);
    expect(previewBody(form({ billId: 41 })).billId).toBe(41);

    const party = { id: 9, label: 'Ramesh Motors' };
    expect(previewBody(form({ billType: 'PARTY', party })).partyId).toBe(9);
    expect(previewBody(form({ billType: 'PARTY', party: null })).partyId).toBeNull();
    expect(previewBody(form({ billType: 'CASH', party })).partyId).toBeNull();
  });

  it('saveBody carries billDate and no billId', () => {
    const body = saveBody(form({ roundOffText: '0.60', billId: 41 }));
    expect(body).toEqual({
      billType: 'CASH', partyId: null, billDate: '2026-11-28',
      lines: [{ itemId: 11, qty: 2, mrp: 500, discountPercent: 10 }], roundOff: 0.6,
    });
    expect('billId' in body).toBe(false);
  });
});

describe('saved-pricing helpers', () => {
  const mrpLine = () => lineFromItem({ id: 11, name: 'Brake Pad', unit: 'Pcs' }, MRP_QUOTE);
  const netLine = () => lineFromItem({ id: 12, name: 'Chain Set', unit: 'Box' }, NET_QUOTE);

  it('pricedChange reports a changed cell, and nothing for equal text or an empty cell', () => {
    expect(pricedChange({ ...mrpLine(), mrp: '550' }, 'mrp'))
      .toEqual({ cell: 'mrp', field: 'MRP', oldText: '500', newText: '550' });
    expect(pricedChange({ ...mrpLine(), discountPercent: '15' }, 'discountPercent'))
      .toEqual({ cell: 'discountPercent', field: 'DISCOUNT_PERCENT', oldText: '10', newText: '15' });
    expect(pricedChange({ ...netLine(), netRate: '900' }, 'netRate'))
      .toEqual({ cell: 'netRate', field: 'NET_RATE', oldText: '923.4', newText: '900' });

    expect(pricedChange({ ...mrpLine(), mrp: '500' }, 'mrp')).toBeNull(); // the same text
    expect(pricedChange({ ...mrpLine(), mrp: '500.00' }, 'mrp')).toBeNull(); // the same number written differently
    expect(pricedChange({ ...mrpLine(), discountPercent: '10.0' }, 'discountPercent')).toBeNull();
    expect(pricedChange({ ...netLine(), netRate: '923.40' }, 'netRate')).toBeNull();
    expect(pricedChange({ ...mrpLine(), mrp: '' }, 'mrp')).toBeNull(); // empty: the preview's message handles it
    expect(pricedChange({ ...mrpLine(), mrp: '.' }, 'mrp')).toBeNull(); // no digit is empty too
    expect(pricedChange({ ...mrpLine(), discountPercent: '0' }, 'discountPercent')).not.toBeNull(); // 0 is a value

    expect(pricedChange(mrpLine(), 'qty')).toBeNull(); // Qty is not a priced cell
    expect(pricedChange({ ...mrpLine(), mrp: '550' }, 'netRate')).toBeNull(); // not a cell of an MRP line
  });

  it('permanentBody names the backend fields and sends no party on a Cash Bill, and applyQuote copies an answer into the line and its base', () => {
    const mrpChange = { cell: 'mrp', field: 'MRP', oldText: '500', newText: '550.00' };
    const discountChange = { cell: 'discountPercent', field: 'DISCOUNT_PERCENT', oldText: '10', newText: '15' };
    const netChange = { cell: 'netRate', field: 'NET_RATE', oldText: '923.4', newText: '900' };

    expect(permanentBody(mrpLine(), mrpChange, 'CASH', null))
      .toEqual({ itemId: 11, customer: 'CASH', partyId: null, field: 'MRP', newValue: 550 });
    expect(permanentBody(netLine(), netChange, 'CASH', null))
      .toEqual({ itemId: 12, customer: 'CASH', partyId: null, field: 'NET_RATE', newValue: 900 });
    expect(permanentBody(mrpLine(), discountChange, 'CASH', 9).partyId).toBeNull(); // a Cash Bill never names a party
    expect(permanentBody(mrpLine(), discountChange, 'PARTY', 9))
      .toEqual({ itemId: 11, customer: 'PARTY', partyId: 9, field: 'DISCOUNT_PERCENT', newValue: 15 });

    // MRP typed as 550.00 and the discount chosen for this bill only: a saved MRP takes the MRP cell and nothing else
    const typed = { ...mrpLine(), mrp: '550.00', discountPercent: '12' };
    const answer = { itemId: 11, itemType: 'MRP', mrp: 550, discountPercent: 10, rate: 495, source: 'ITEM_DEFAULT' };
    expect(applyQuote(typed, answer, 'mrp')).toMatchObject({
      mrp: '550', discountPercent: '12', base: { mrp: '550', discountPercent: '10', netRate: '' },
    });
    expect(typed.mrp).toBe('550.00'); // the line itself is not changed
    expect(applyQuote(typed, answer)).toMatchObject({
      mrp: '550', discountPercent: '10', netRate: '', base: { mrp: '550', discountPercent: '10', netRate: '' },
    });
    expect(applyQuote({ ...netLine(), netRate: '900' }, { ...NET_QUOTE, rate: 900 }, 'netRate')).toMatchObject({
      mrp: '', discountPercent: '', netRate: '900', base: { mrp: '', discountPercent: '', netRate: '900' },
    });
  });
});

describe('edit helpers', () => {
  const SAVED_LINES = [
    { lineNo: 1, itemId: 11, itemName: 'Brake Pad', unit: 'Pcs', itemType: 'MRP', mrp: 500, discountPercent: 10, rate: 450, qty: 2, amount: 900 },
    { lineNo: 2, itemId: null, itemName: 'Old Spring', unit: 'Pcs', itemType: 'NET_RATE', mrp: null, discountPercent: null, rate: 76, qty: 3, amount: 228 },
  ];
  const CASH_BILL = { id: 7, billNo: 'C-1250', billType: 'CASH', partyId: null, partyName: null, billDate: '2026-12-01', lines: SAVED_LINES };
  const PARTY_BILL = { ...CASH_BILL, id: 8, billNo: 'P-2001', billType: 'PARTY', partyId: 7, partyName: 'Ramesh Motors' };

  it('formFromBill starts the form from a Cash Bill and a Party Bill, with every saved line kept under its line number', () => {
    const cash = formFromBill(CASH_BILL);
    expect(cash).toMatchObject({ billId: 7, billType: 'CASH', party: null, billDate: '2026-12-01', roundOffText: '' });
    expect(cash.lines).toHaveLength(2);
    expect(cash.lines[0]).toMatchObject({ itemId: 11, keepLineNo: 1, name: 'Brake Pad', mrp: '500', discountPercent: '10', netRate: '', qty: '2' });
    expect(cash.lines[1]).toMatchObject({ itemId: null, keepLineNo: 2, name: 'Old Spring', netRate: '76', qty: '3' });
    expect(cash.lines[0].key).not.toBe(cash.lines[1].key);

    const party = formFromBill(PARTY_BILL);
    expect(party).toMatchObject({ billId: 8, billType: 'PARTY', party: { id: 7, label: 'Ramesh Motors' } });
    expect(previewBody(party)).toMatchObject({ billId: 8, billType: 'PARTY', partyId: 7, roundOff: null });
    expect(previewBody(party).lines).toEqual([
      { keepLineNo: 1, qty: 2, mrp: 500, discountPercent: 10 },
      { keepLineNo: 2, qty: 3, netRate: 76 },
    ]);
  });

  it('formChanged sees a typed cell, a removed line, a new date, a new customer and a typed Round Off, and not an untouched form', () => {
    const original = formFromBill(CASH_BILL);
    expect(formChanged(original, original)).toBe(false);
    expect(formChanged({ ...original, lines: [...original.lines] }, original)).toBe(false);

    const typed = { ...original, lines: [{ ...original.lines[0], qty: '5' }, original.lines[1]] };
    expect(formChanged(typed, original)).toBe(true);
    expect(formChanged({ ...original, lines: [original.lines[0]] }, original)).toBe(true);
    expect(formChanged({ ...original, billDate: '2026-12-02' }, original)).toBe(true);
    expect(formChanged({ ...original, billType: 'PARTY', party: { id: 7, label: 'Ramesh Motors' } }, original)).toBe(true);
    expect(formChanged({ ...original, roundOffText: '0.00' }, original)).toBe(true);
  });

  it('roundOffBoxText writes a saved Round Off as the box shows it', () => {
    expect(roundOffBoxText(-0.4)).toBe('-0.40');
    expect(roundOffBoxText(0)).toBe('0.00');
    expect(roundOffBoxText(1250.5)).toBe('1250.50');
    expect(roundOffBoxText(null)).toBe('');
  });
});
