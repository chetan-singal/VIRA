import { useEffect, useRef } from 'react';
import { limitDigits, limitMoney } from '../../lib/decimalText';
import IconButton from '../ui/IconButton';
import { Money } from '../ui/Money';

const DASH = '—';

function CellInput({ label, value, error, onChange, onBlur, onKeyDown, inputRef, className }) {
  return (
    <div className="nb-cell">
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        aria-invalid={error ? 'true' : undefined}
        className={`input num nb-input ${className ?? ''}`.trim()}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      {error && <div className="nb-cell-error" role="alert">{error}</div>}
    </div>
  );
}

/**
 * The lines of the bill (SRS §10.4): S.No., Item Name, Unit, MRP, Disc. (%), Rate, Qty, Amount and a Remove icon.
 * MRP, Disc. and Qty are boxes; Rate and Amount are the preview's figures and are never worked out here.
 *   lines         the screen's lines (see lib/billLines.js)
 *   figures       { [line.key]: the preview's line } for the lines the latest answer covers
 *   fieldErrors   { 'lines[0].qty': 'message', ... }
 *   pending       true while a newer answer is on its way: the figures are dimmed
 *   focusRequest  { key } puts the cursor in that line's Qty box with its text selected
 *   onCommit      (index, cell, next) when an MRP, Disc. or Net Rate box is left or Enter is pressed in it; cell is
 *                 mrp, discountPercent or netRate and next is the box receiving the focus, or null.
 *                 Enter then moves to that line's Qty box.
 */
export default function BillGrid({
  lines, figures = {}, fieldErrors = {}, pending = false, focusRequest = null, onChangeCell, onCommit, onRemove, onQtyEnter,
}) {
  const qtyBoxes = useRef(new Map());

  // Enter in a priced box commits it and moves on to the Qty box of the same line.
  function commitOnEnter(event, index, cell, key) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const qty = qtyBoxes.current.get(key);
    onCommit?.(index, cell, qty);
    qty?.focus();
    qty?.select();
  }

  useEffect(() => {
    if (!focusRequest) return;
    const box = qtyBoxes.current.get(focusRequest.key);
    if (!box) return;
    box.focus();
    box.select();
    box.scrollIntoView?.({ block: 'nearest' });
  }, [focusRequest]);

  return (
    <div className={`nb-grid${pending ? ' is-pending' : ''}`}>
      <table className="nb-table">
        <thead>
          <tr>
            <th className="nb-col-no">S.No.</th>
            <th>Item Name</th>
            <th className="nb-col-unit">Unit</th>
            <th className="r nb-col-num">MRP (₹)</th>
            <th className="r nb-col-disc">Disc. (%)</th>
            <th className="r nb-col-num">Rate (₹)</th>
            <th className="r nb-col-qty">Qty</th>
            <th className="r nb-col-num">Amount (₹)</th>
            <th className="nb-col-act"><span className="sr-only">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          {lines.length === 0 && (
            <tr>
              <td colSpan={9} className="nb-empty">Search for an item above to start the bill</td>
            </tr>
          )}
          {lines.map((line, index) => {
            const n = index + 1;
            const isMrp = line.itemType === 'MRP';
            const at = (field) => fieldErrors[`lines[${index}].${field}`];
            const figure = figures[line.key];
            const priceField = isMrp ? 'mrp' : 'netRate';
            const identityError = at('itemId') ?? at('keepLineNo');
            return (
              <tr key={line.key}>
                <td className="nb-col-no num">{n}</td>
                <td>
                  <div className="nb-name" title={line.name}>{line.name}</div>
                  {identityError && <div className="nb-cell-error left" role="alert">{identityError}</div>}
                </td>
                <td>{line.unit}</td>
                <td className="r">
                  <CellInput
                    label={isMrp ? `MRP of line ${n}` : `Net Rate of line ${n}`}
                    value={line[priceField]}
                    error={at(priceField)}
                    onChange={(text) => onChangeCell(line.key, priceField, limitMoney(text))}
                    onBlur={(event) => onCommit?.(index, priceField, event.relatedTarget)}
                    onKeyDown={(event) => commitOnEnter(event, index, priceField, line.key)}
                  />
                </td>
                <td className="r">
                  {isMrp ? (
                    <CellInput
                      label={`Discount % of line ${n}`}
                      value={line.discountPercent}
                      error={at('discountPercent')}
                      onChange={(text) => onChangeCell(line.key, 'discountPercent', limitMoney(text))}
                      onBlur={(event) => onCommit?.(index, 'discountPercent', event.relatedTarget)}
                      onKeyDown={(event) => commitOnEnter(event, index, 'discountPercent', line.key)}
                    />
                  ) : (
                    <span className="subtle">{DASH}</span>
                  )}
                </td>
                <td className="r nb-figure num"><Money value={figure?.rate} /></td>
                <td className="r">
                  <CellInput
                    label={`Qty of line ${n}`}
                    value={line.qty}
                    error={at('qty')}
                    className="nb-qty"
                    inputRef={(box) => {
                      if (box) qtyBoxes.current.set(line.key, box);
                      else qtyBoxes.current.delete(line.key);
                    }}
                    onChange={(text) => onChangeCell(line.key, 'qty', limitDigits(text))}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        onQtyEnter?.();
                      }
                    }}
                  />
                </td>
                <td className="r nb-figure num"><Money value={figure?.amount} /></td>
                <td className="nb-col-act">
                  <IconButton icon="delete" tone="delete" label={`Remove line ${n}`} onClick={() => onRemove(line.key)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
