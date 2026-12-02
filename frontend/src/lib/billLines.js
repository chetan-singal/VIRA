import { moneyOrNull } from './forms';

/*
 * Pure functions between the New Bill screen's state and the backend's request bodies.
 * Money and quantity stay text on the screen; they become numbers here and only here (through
 * moneyOrNull), and every body is built field by field. Nothing here adds, multiplies or rounds.
 *
 * One grid row (a "line"):
 *   key          a counter for React; never sent
 *   itemId       the Item, or null on a kept line whose Item was deleted
 *   keepLineNo   the saved line number on a kept line (edit mode), otherwise null
 *   name, unit, itemType   from the search pick or the saved line (replaced by the preview's snapshot)
 *   mrp, discountPercent, netRate   text as typed; an MRP line uses the first two, a Net Rate line the third
 *   qty          text, digits only
 *   base         { mrp, discountPercent, netRate }: the text each priced cell had when last committed
 *
 * The form: { billId, billType, party, billDate, lines, roundOffText }
 *   billId null for a new bill; party is { id, label } or null; roundOffText '' means automatic.
 */

let lastKey = 0;

function newKey() {
  lastKey += 1;
  return lastKey;
}

const text = (value) => (value === null || value === undefined ? '' : String(value));

function withBase(line) {
  return { ...line, base: { mrp: line.mrp, discountPercent: line.discountPercent, netRate: line.netRate } };
}

/** A new line from a search pick and its price quote (GET /api/pricing/quote). Qty starts at 1. */
export function lineFromItem(item, quote) {
  const isMrp = quote.itemType === 'MRP';
  return withBase({
    key: newKey(),
    itemId: item.id,
    keepLineNo: null,
    name: item.name,
    unit: item.unit,
    itemType: quote.itemType,
    mrp: isMrp ? text(quote.mrp) : '',
    discountPercent: isMrp ? text(quote.discountPercent) : '',
    netRate: isMrp ? '' : text(quote.rate),
    qty: '1',
  });
}

/** A line kept from a saved bill (a line of GET /api/bills/{id}); it sends keepLineNo, not an Item. */
export function lineFromSaved(saved) {
  const isMrp = saved.itemType === 'MRP';
  return withBase({
    key: newKey(),
    itemId: saved.itemId ?? null,
    keepLineNo: saved.lineNo,
    name: saved.itemName,
    unit: saved.unit,
    itemType: saved.itemType,
    mrp: isMrp ? text(saved.mrp) : '',
    discountPercent: isMrp ? text(saved.discountPercent) : '',
    netRate: isMrp ? '' : text(saved.rate),
    qty: text(saved.qty),
  });
}

/** One line of a request: itemId or keepLineNo (never both), qty, and the priced cells of its type. */
export function lineBody(line) {
  const body = line.keepLineNo === null || line.keepLineNo === undefined
    ? { itemId: line.itemId }
    : { keepLineNo: line.keepLineNo };
  body.qty = moneyOrNull(line.qty);
  if (line.itemType === 'MRP') {
    body.mrp = moneyOrNull(line.mrp);
    body.discountPercent = moneyOrNull(line.discountPercent);
  } else {
    body.netRate = moneyOrNull(line.netRate);
  }
  return body;
}

function partyIdOf(form) {
  return form.billType === 'PARTY' && form.party ? form.party.id : null;
}

/** Body of POST /api/bills/preview. roundOff is null while the Round Off is automatic. */
export function previewBody(form) {
  return {
    billId: form.billId ?? null,
    billType: form.billType,
    partyId: partyIdOf(form),
    lines: form.lines.map(lineBody),
    roundOff: moneyOrNull(form.roundOffText),
  };
}

/** Body of POST /api/bills (and PUT /api/bills/{id}): the same bill plus its date, never a billId. */
export function saveBody(form) {
  return {
    billType: form.billType,
    partyId: partyIdOf(form),
    billDate: form.billDate,
    lines: form.lines.map(lineBody),
    roundOff: moneyOrNull(form.roundOffText),
  };
}
