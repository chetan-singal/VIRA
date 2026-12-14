import { BILL_KEYS } from '../../lib/billKeys';

/**
 * The strip under the New Bill screen that lists the function keys in use. It is built from BILL_KEYS, and each
 * label is a button that does what its key does. disabled is { [action]: true } for an action that cannot run now.
 */
export default function ShortcutBar({ onAction, disabled = {} }) {
  return (
    <div className="nb-shortcuts" role="toolbar" aria-label="Keyboard shortcuts">
      {BILL_KEYS.map(({ key, label, action }) => (
        <button key={key} type="button" className="nb-shortcut" disabled={Boolean(disabled[action])} onClick={() => onAction(action)}>
          <kbd>{key}</kbd>{' '}<span>{label}</span>
        </button>
      ))}
    </div>
  );
}
