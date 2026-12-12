import { sanitizeMoney } from '../../lib/forms';
import { formatCount } from '../../lib/format';
import Button from '../ui/Button';
import { Balance, Money } from '../ui/Money';

// The automatic Round Off as the server sent it, written with two decimals and no grouping so it can sit in a box.
const plain = new Intl.NumberFormat('en-US', { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });
const autoText = (value) => (value === null || value === undefined ? '' : plain.format(value));

/**
 * The totals panel (SRS §10.8). Every figure is the preview's; nothing is added up here. Round Off shows the
 * automatic value until something is typed (roundOffText is '' while automatic); Auto goes back to automatic.
 * On a Party Bill (partyBill) Previous Balance and Total Due follow Grand Total, as the preview sent them (SRS §10.9).
 */
export default function BillTotals({
  totals, pending = false, roundOffText, onRoundOffChange, onAuto, roundOffError, partyBill = false, previousBalance, totalDue,
}) {
  const manual = roundOffText !== '';

  return (
    <div className={`nb-totals-panel${pending ? ' is-pending' : ''}`}>
      <dl className="nb-totals">
        <dt>Total Items</dt>
        <dd className="num">{formatCount(totals?.lineCount)}</dd>
        <dt>Total Quantity</dt>
        <dd className="num">{formatCount(totals?.totalQty)}</dd>
        <dt>Total MRP</dt>
        <dd><Money value={totals?.totalMrp} /></dd>
        <dt>Total Discount</dt>
        <dd><Money value={totals?.totalDiscount} /></dd>
        <dt>Net Amount</dt>
        <dd><Money value={totals?.netAmount} /></dd>
        <dt><label htmlFor="bill-round-off">Round Off</label></dt>
        <dd>
          <div className="nb-roundoff">
            <div className="input-adorn">
              <span>₹</span>
              <input
                id="bill-round-off"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                className="input num"
                aria-invalid={roundOffError ? 'true' : undefined}
                placeholder="Auto"
                value={manual ? roundOffText : autoText(totals?.roundOff)}
                onFocus={(event) => event.target.select()}
                onChange={(event) => onRoundOffChange(sanitizeMoney(event.target.value, true))}
              />
            </div>
            <Button size="sm" variant="ghost" disabled={!manual} onClick={onAuto}>Auto</Button>
          </div>
          {roundOffError && <div className="field-error nb-roundoff-error" role="alert">{roundOffError}</div>}
        </dd>
        <dt className="nb-grand">Grand Total</dt>
        <dd className="nb-grand"><Money value={totals?.grandTotal} /></dd>
        {partyBill && (
          <>
            <dt>Previous Balance</dt>
            <dd><Balance value={previousBalance} /></dd>
            <dt className="nb-due">Total Due</dt>
            <dd className="nb-due"><Balance value={totalDue} /></dd>
          </>
        )}
      </dl>
    </div>
  );
}
