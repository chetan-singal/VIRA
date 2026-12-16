import RowActions from '../records/RowActions';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import { InlineAlert } from '../ui/Feedback';
import StatusBadges from '../ui/StatusBadges';

/**
 * What Edit Bill shows instead of the form when the server says the bill cannot be edited (SRS §20.5): the server's
 * reason, the bill number with its status badges and a Back button. A deleted bill also gets the shared row actions,
 * which offer Restore (disabled, with the server's reason, while its Party is deleted). onRestored reloads the bill.
 */
export default function BlockedBillPanel({ bill, onBack, onRestored }) {
  const isParty = bill.billType === 'PARTY';
  const reason = bill.actions?.blockedReason
    ?? (bill.deleted ? 'This bill is deleted. Restore it to edit it.' : 'This bill cannot be edited.');

  return (
    <section className="panel" aria-label="Bill cannot be edited">
      <div className="panel-body stack">
        <InlineAlert tone="warning">{reason}</InlineAlert>
        <div className="row">
          <strong>{`Bill ${bill.billNo}`}</strong>
          <Badge tone={isParty ? 'purple' : 'green'}>{isParty ? 'Party' : 'Cash'}</Badge>
          <StatusBadges record={bill} />
        </div>
        <div className="row">
          <Button onClick={onBack}>Back</Button>
          {bill.deleted && (
            <RowActions
              type="bill"
              record={bill}
              labeled
              onChanged={(change) => {
                if (change.action === 'restored') onRestored();
              }}
            />
          )}
        </div>
      </div>
    </section>
  );
}
