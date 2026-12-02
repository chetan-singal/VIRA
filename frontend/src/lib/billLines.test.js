import { describe, expect, it } from 'vitest';
import { lineBody, lineFromItem, lineFromSaved, previewBody, saveBody } from './billLines';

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
