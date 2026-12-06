import { useEffect, useId, useRef, useState } from 'react';
import { describeError } from '../../lib/errors';
import Button from '../ui/Button';
import { InlineAlert } from '../ui/Feedback';
import Icon from '../ui/Icon';
import Modal from '../ui/Modal';

const TITLES = { MRP: 'Change MRP', DISCOUNT_PERCENT: 'Change Discount', NET_RATE: 'Change Net Rate' };
const NAMES = { MRP: 'the MRP', DISCOUNT_PERCENT: 'the discount', NET_RATE: 'the Net Rate' };

/** A value as it was typed, for display only: ₹ before money, % after a discount, a dash for nothing. */
function shown(field, value) {
  if (value === '') return '—';
  return field === 'DISCOUNT_PERCENT' ? `${value}%` : `₹${value}`;
}

/** What Save Permanently stores for this change (SRS 8.1 to 8.3). */
function permanentNote(field, billType) {
  if (field === 'MRP') return "Save Permanently changes this item's MRP for every future bill.";
  const customer = billType === 'PARTY' ? 'Party' : 'Cash';
  const what = field === 'DISCOUNT_PERCENT' ? 'discount' : 'Net Rate';
  return `Save Permanently stores this as the ${customer} ${what} for this item.`;
}

/**
 * The popup of SRS section 8: an MRP, Disc. or Net Rate box was committed with a different value.
 *   line             the bill line (its name and itemId are shown and used)
 *   change           { cell, field, oldText, newText } from pricedChange; field is MRP, DISCOUNT_PERCENT or NET_RATE
 *   billType         CASH or PARTY: says which customer a discount or a Net Rate is stored for
 *   onSavePermanent  async: writes the value for future bills at once. If it throws, its message is shown here and
 *                    the popup stays open; the parent closes the popup when it succeeds
 *   onThisBillOnly   keep the value on this line only
 *   onCancel         put the old value back (also Esc and the close button)
 * The focus starts on This Bill Only, the choice that writes nothing. While Save Permanently runs, everything is locked.
 */
export default function PricingChoiceDialog({ line, change, billType, onSavePermanent, onThisBillOnly, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const reasonId = useId();
  const safeChoice = useRef(null);
  const noItem = line.itemId === null || line.itemId === undefined;

  // The Save Permanently button is disabled while its request runs, which drops the focus out of the dialog.
  // After a refusal the focus goes back to This Bill Only, so Enter and Esc work again.
  useEffect(() => {
    if (error) safeChoice.current?.focus();
  }, [error]);

  async function savePermanent() {
    setBusy(true);
    setError(null);
    try {
      await onSavePermanent();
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
      title={TITLES[change.field]}
      dismissible={!busy}
      onClose={onCancel}
      footer={(
        <>
          <Button busy={busy} disabled={noItem} aria-describedby={noItem ? reasonId : undefined} onClick={savePermanent}>
            Save Permanently
          </Button>
          <Button ref={safeChoice} variant="primary" data-autofocus disabled={busy} onClick={onThisBillOnly}>This Bill Only</Button>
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
            You changed {NAMES[change.field]} of <strong>{line.name}</strong> from {shown(change.field, change.oldText)} to{' '}
            {shown(change.field, change.newText)}.
          </p>
          <p className="muted">{permanentNote(change.field, billType)}</p>
          {noItem && (
            <div id={reasonId}>
              <InlineAlert tone="warning">This item no longer exists, so its price cannot be saved permanently.</InlineAlert>
            </div>
          )}
          {error && <InlineAlert tone="error">{describeError(error)}</InlineAlert>}
        </div>
      </div>
    </Modal>
  );
}
