import { useEffect, useRef, useState } from 'react';
import { pricingApi } from '../../api/endpoints';
import { applyQuote } from '../../lib/billLines';
import { describeError } from '../../lib/errors';
import Button from '../ui/Button';
import { InlineAlert } from '../ui/Feedback';
import Icon from '../ui/Icon';
import Modal from '../ui/Modal';

const hasItem = (line) => line.itemId !== null && line.itemId !== undefined;

function quoteParams(itemId, target) {
  return target.billType === 'PARTY'
    ? { itemId, customer: 'PARTY', partyId: target.partyId }
    : { itemId, customer: 'CASH' };
}

/** A line priced again for the new customer: the quote's prices and type, the same Qty, an ordinary line from now on. */
function repriced(line, quote) {
  return { ...applyQuote({ ...line, itemType: quote.itemType ?? line.itemType }, quote), keepLineNo: null };
}

/**
 * Asked when the customer of a bill that already has lines changes (P9-10).
 *   lines      the bill's lines (see lib/billLines.js)
 *   from, to   the names shown: Cash or a party's name
 *   target     { billType, partyId } of the new customer, used to ask for the prices
 *   onReload   (lines) the same lines priced again for the new customer; every line that has an item is asked for
 *              at once, Qty stays, and a kept line becomes an ordinary line. A line whose Item was deleted keeps
 *              its saved prices. If any request fails the message shows here and nothing is returned
 *   onKeep     the new customer, every price as it is
 *   onCancel   no change at all (also Esc and the close button)
 * The focus starts on Keep current prices, the choice that changes nothing.
 */
export default function ChangeCustomerDialog({ lines, from, to, target, onReload, onKeep, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const keepBox = useRef(null);
  const withoutItem = lines.filter((line) => !hasItem(line)).length;

  // The Reload button is disabled while its requests run, which drops the focus out of the dialog.
  // After a failure the focus goes back to Keep current prices, so Enter and Esc work again.
  useEffect(() => {
    if (error) keepBox.current?.focus();
  }, [error]);

  async function reload() {
    setBusy(true);
    setError(null);
    try {
      const quotes = await Promise.all(
        lines.map((line) => (hasItem(line) ? pricingApi.quote(quoteParams(line.itemId, target)) : null)),
      );
      onReload(lines.map((line, index) => (quotes[index] ? repriced(line, quotes[index]) : line)));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      size="md"
      title="Change customer"
      dismissible={!busy}
      onClose={onCancel}
      footer={(
        <>
          <Button busy={busy} onClick={reload}>Reload prices</Button>
          <Button ref={keepBox} variant="primary" data-autofocus disabled={busy} onClick={onKeep}>Keep current prices</Button>
          <Button disabled={busy} onClick={onCancel}>Cancel</Button>
        </>
      )}
    >
      <div className="confirm-row">
        <div className="confirm-icon primary">
          <Icon name="rupee" size={18} />
        </div>
        <div className="confirm-body stack">
          <p>
            The customer of this bill changes from <strong>{from}</strong> to <strong>{to}</strong>. Customers can have
            different saved prices.
          </p>
          <p className="muted">
            <strong>Reload prices</strong> asks for the prices of {to} for every item on the bill; quantities stay.{' '}
            <strong>Keep current prices</strong> leaves every price as it is.
          </p>
          {withoutItem > 0 && (
            <InlineAlert tone="info">
              {withoutItem === 1
                ? '1 line whose item no longer exists keeps its saved price.'
                : `${withoutItem} lines whose items no longer exist keep their saved prices.`}
            </InlineAlert>
          )}
          {error && <InlineAlert tone="error">{describeError(error)}</InlineAlert>}
        </div>
      </div>
    </Modal>
  );
}
