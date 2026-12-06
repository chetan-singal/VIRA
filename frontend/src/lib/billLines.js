import { normalizeDecimal, sameDecimal } from './decimalText';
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

/*
 * Saved-pricing changes (SRS section 8). A priced cell is mrp, discountPercent or netRate. When one is committed
 * with a different value the screen asks what to do with it; these helpers decide whether there is a change,
 * build the request for Save Permanently and copy the server's answer back into the line.
 */

// The backend's names for the priced cells (PricedField of POST /api/pricing/permanent-changes).
const PRICED_FIELDS = { mrp: 'MRP', discountPercent: 'DISCOUNT_PERCENT', netRate: 'NET_RATE' };

// An MRP line has the first two cells, a Net Rate line the third.
const pricedCells = (line) => (line.itemType === 'MRP' ? ['mrp', 'discountPercent'] : ['netRate']);

/**
 * The change just committed in a priced cell, or null when there is none: the cell is empty, or its text reads
 * as the same number as the text it had when last committed (line.base), so 500 and 500.00 are no change.
 * Returns { cell, field, oldText, newText }; field is the backend's name for the cell.
 */
export function pricedChange(line, cell) {
  if (!pricedCells(line).includes(cell)) return null;
  const newText = text(line[cell]);
  const oldText = text(line.base?.[cell]);
  if (normalizeDecimal(newText) === '' || sameDecimal(newText, oldText)) return null;
  return { cell, field: PRICED_FIELDS[cell], oldText, newText };
}

/**
 * Body of POST /api/pricing/permanent-changes for a change from pricedChange. A Cash Bill sends customer CASH and
 * no party; a Party Bill sends customer PARTY and the bill's party. The value is converted here, once.
 */
export function permanentBody(line, change, billType, partyId) {
  const party = billType === 'PARTY';
  return {
    itemId: line.itemId,
    customer: party ? 'PARTY' : 'CASH',
    partyId: party ? (partyId ?? null) : null,
    field: change.field,
    newValue: moneyOrNull(change.newText),
  };
}

/**
 * Copies a price answer (a PriceQuote) into the line and into its base. With a cell only that cell is taken, so a
 * saved change in one cell never overwrites what was chosen for another cell (This Bill Only); without a cell every
 * priced cell of the line's type is taken. The line is not changed in place.
 */
export function applyQuote(line, quote, cell) {
  const answer = { mrp: text(quote.mrp), discountPercent: text(quote.discountPercent), netRate: text(quote.rate) };
  const taken = {};
  for (const name of cell ? [cell] : pricedCells(line)) taken[name] = answer[name];
  return { ...line, ...taken, base: { ...line.base, ...taken } };
}
