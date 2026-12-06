import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { billApi, pricingApi } from '../api/endpoints';
import AddItemDialog from '../components/bill/AddItemDialog';
import BillGrid from '../components/bill/BillGrid';
import BillTotals from '../components/bill/BillTotals';
import ItemSearch from '../components/bill/ItemSearch';
import PricingChoiceDialog from '../components/bill/PricingChoiceDialog';
import { DateInput } from '../components/form/inputs';
import Button from '../components/ui/Button';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { InlineAlert, LoadingRow } from '../components/ui/Feedback';
import { useToast } from '../components/ui/Toast';
import { useBillPreview } from '../hooks/useBillPreview';
import { applyQuote, lineFromItem, permanentBody, previewBody, pricedChange, saveBody } from '../lib/billLines';
import { describeError, fieldErrorMap } from '../lib/errors';
import { todayIso } from '../lib/format';
import { useAppState } from '../state/AppState';

const SEARCH_ID = 'bill-item-search';
const DATE_ID = 'bill-date';

function freshForm() {
  return { billId: null, billType: 'CASH', party: null, billDate: todayIso(), lines: [], roundOffText: '' };
}

/** The form with the line that has this key replaced by change(line). */
function mapLine(form, key, change) {
  return { ...form, lines: form.lines.map((line) => (line.key === key ? change(line) : line)) };
}

function reducer(form, action) {
  switch (action.type) {
    case 'reset':
      return freshForm();
    case 'setDate':
      return { ...form, billDate: action.value };
    case 'addLine':
      return { ...form, lines: [...form.lines, action.line] };
    case 'removeLine':
      return { ...form, lines: form.lines.filter((line) => line.key !== action.key) };
    case 'setCell':
      return { ...form, lines: form.lines.map((line) => (line.key === action.key ? { ...line, [action.field]: action.text } : line)) };
    case 'keepCell': // This Bill Only: the typed text becomes the cell's base
      return mapLine(form, action.key, (line) => ({ ...line, base: { ...line.base, [action.cell]: line[action.cell] } }));
    case 'restoreCell': // Cancel: the cell goes back to its base
      return mapLine(form, action.key, (line) => ({ ...line, [action.cell]: line.base[action.cell] }));
    case 'takeQuote': // Save Permanently: the cell, and its base, take the server's answer
      return mapLine(form, action.key, (line) => applyQuote(line, action.quote, action.cell));
    case 'setRoundOff':
      return { ...form, roundOffText: action.text };
    default:
      return form;
  }
}

const focusSearch = () => document.getElementById(SEARCH_ID)?.focus();

/** Errors on a cell or on Round Off show under that box; every other error shows in the alert above the buttons. */
function isCellOrRoundOff(field) {
  return /^lines\[\d+\]\./.test(field) || field === 'roundOff';
}

function NewBillForm({ settings }) {
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, dispatch] = useReducer(reducer, undefined, freshForm);
  const formRef = useRef(form);
  formRef.current = form;

  const [nextNo, setNextNo] = useState(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(null); // { form, fieldErrors, text }: shown only while the form is unchanged
  const [focusRequest, setFocusRequest] = useState(null);
  const [adding, setAdding] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [pendingChange, setPendingChange] = useState(null); // { key, cell }: the committed cell the popup asks about
  const returnTo = useRef(null); // the box the user was heading for when the popup opened

  const preview = useBillPreview(previewBody(form));

  const loadNextNumber = useCallback(async (billType) => {
    try {
      const answer = await billApi.nextNumber(billType);
      setNextNo(answer.billNo);
    } catch {
      setNextNo(null); // the number is only for show: Save still works and the toast names the issued number
    }
  }, []);

  useEffect(() => { loadNextNumber(form.billType); }, [form.billType, loadNextNumber]);

  useEffect(() => {
    if (settings.defaultFocusField === 'bill_date') document.getElementById(DATE_ID)?.focus();
    else focusSearch();
  }, [settings.defaultFocusField]);

  // The preview's figures belong to the lines that were sent with it: keep that pairing by line key, so a line
  // added or removed while an answer is on its way never shows another line's figures.
  const answered = useRef({ result: null, keys: [] });
  if (preview.result !== answered.current.result) {
    answered.current = { result: preview.result, keys: form.lines.map((line) => line.key) };
  }
  const figures = {};
  answered.current.keys.forEach((key, index) => {
    const figure = answered.current.result?.lines?.[index];
    if (figure) figures[key] = figure;
  });

  const shown = failure && failure.form === form ? failure : null;
  const fieldErrors = { ...preview.fieldErrors, ...(shown?.fieldErrors ?? {}) };
  const alertTexts = [
    ...(preview.error && !preview.error.fieldErrors?.length ? [describeError(preview.error)] : []),
    ...Object.entries(fieldErrors).filter(([field]) => !isCellOrRoundOff(field)).map(([, message]) => message),
    ...(shown?.text ? [shown.text] : []),
  ];
  const canSave = form.lines.length > 0 && !preview.pending && !preview.error && !saving;

  // The popup asks about the cell that was just committed with a different value (SRS section 8).
  const pendingLine = pendingChange ? form.lines.find((line) => line.key === pendingChange.key) : undefined;
  const pendingPrice = pendingLine ? pricedChange(pendingLine, pendingChange.cell) : null;

  async function addItem(item) {
    setFailure(null);
    try {
      const quote = await pricingApi.quote({ itemId: item.id, customer: 'CASH' });
      const line = lineFromItem(item, quote);
      dispatch({ type: 'addLine', line });
      setFocusRequest({ key: line.key });
    } catch (error) {
      setFailure({ form: formRef.current, fieldErrors: {}, text: describeError(error) });
    }
  }

  function addNewItem(saved) {
    setAdding(false);
    addItem({ id: saved.id, name: saved.name, unit: saved.unit, itemType: saved.itemType });
  }

  // An MRP, Disc. or Net Rate box was left or Enter was pressed in it: a different value asks what to do with it.
  function commitCell(index, cell, next = null) {
    const line = formRef.current.lines[index];
    if (!line || !pricedChange(line, cell)) return;
    returnTo.current = next;
    setPendingChange({ key: line.key, cell });
  }

  // Closes the popup and puts the cursor in the box the user was heading for.
  function closePopup() {
    setPendingChange(null);
    if (returnTo.current?.isConnected) returnTo.current.focus();
    returnTo.current = null;
  }

  function keepOnThisBill() {
    dispatch({ type: 'keepCell', key: pendingChange.key, cell: pendingChange.cell });
    closePopup();
  }

  function cancelChange() {
    dispatch({ type: 'restoreCell', key: pendingChange.key, cell: pendingChange.cell });
    closePopup();
  }

  // Save Permanently is its own request, made at once; the bill is not saved and saving it never writes pricing.
  // A refusal is thrown to the popup, which shows the message and stays open.
  async function savePermanently() {
    const { key, cell } = pendingChange;
    const partyId = form.party ? form.party.id : null;
    const quote = await pricingApi.savePermanent(permanentBody(pendingLine, pendingPrice, form.billType, partyId));
    dispatch({ type: 'takeQuote', key, cell, quote });
    closePopup();
  }

  async function save() {
    if (!canSave) return;
    const sent = form;
    setSaving(true);
    setFailure(null);
    try {
      const saved = await billApi.create(saveBody(sent));
      toast.success(`Bill ${saved.billNo} saved`);
      dispatch({ type: 'reset' });
      setPendingChange(null);
      setFocusRequest(null);
      loadNextNumber('CASH');
      focusSearch();
    } catch (error) {
      if (error?.status === 400 && error.fieldErrors?.length) {
        setFailure({ form: sent, fieldErrors: fieldErrorMap(error), text: null });
      } else {
        setFailure({ form: sent, fieldErrors: {}, text: describeError(error) });
      }
    } finally {
      setSaving(false);
    }
  }

  function resetBill() {
    dispatch({ type: 'reset' });
    setFailure(null);
    setPendingChange(null);
    setFocusRequest(null);
    focusSearch();
  }

  function clear() {
    if (form.lines.length > 0) setConfirmingClear(true);
    else resetBill();
  }

  function cancel() {
    navigate(location.key !== 'default' ? -1 : '/');
  }

  return (
    <div className="nb-page">
      <section className="nb-head" aria-label="Bill details">
        <div className="field">
          <label className="field-label" htmlFor="bill-no">Next bill no.</label>
          <input id="bill-no" className="input num" readOnly tabIndex={-1} value={nextNo ?? '—'} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor={DATE_ID}>Date</label>
          <DateInput id={DATE_ID} value={form.billDate} onChange={(event) => dispatch({ type: 'setDate', value: event.target.value })} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="bill-customer">Customer</label>
          <input id="bill-customer" className="input" readOnly tabIndex={-1} value="Cash" />
        </div>
        <div className="nb-search">
          <div className="field nb-search-field">
            <label className="field-label" htmlFor={SEARCH_ID}>Search Item</label>
            <ItemSearch onPick={addItem} />
          </div>
          <Button icon="plus" onClick={() => setAdding(true)}>Add New Item</Button>
        </div>
      </section>

      <BillGrid
        lines={form.lines}
        figures={figures}
        fieldErrors={fieldErrors}
        pending={preview.pending}
        focusRequest={focusRequest}
        onChangeCell={(key, field, text) => dispatch({ type: 'setCell', key, field, text })}
        onCommit={commitCell}
        onRemove={(key) => {
          dispatch({ type: 'removeLine', key });
          focusSearch();
        }}
        onQtyEnter={focusSearch}
      />

      <section className="nb-bottom" aria-label="Totals and actions">
        <div className="nb-actions">
          {alertTexts.length > 0 && <InlineAlert tone="error">{alertTexts.join(' ')}</InlineAlert>}
          <div className="nb-actions-row">
            <Button onClick={cancel}>Cancel</Button>
            <Button onClick={clear}>Clear</Button>
            <Button variant="primary" busy={saving} disabled={!canSave} onClick={save}>Save</Button>
          </div>
        </div>
        <BillTotals
          totals={preview.result?.totals}
          pending={preview.pending}
          roundOffText={form.roundOffText}
          roundOffError={fieldErrors.roundOff}
          onRoundOffChange={(text) => dispatch({ type: 'setRoundOff', text })}
          onAuto={() => dispatch({ type: 'setRoundOff', text: '' })}
        />
      </section>

      {adding && <AddItemDialog onSaved={addNewItem} onClose={() => setAdding(false)} />}
      {pendingPrice && (
        <PricingChoiceDialog
          line={pendingLine}
          change={pendingPrice}
          billType={form.billType}
          onSavePermanent={savePermanently}
          onThisBillOnly={keepOnThisBill}
          onCancel={cancelChange}
        />
      )}
      <ConfirmDialog
        open={confirmingClear}
        title="Clear this bill?"
        tone="danger"
        confirmLabel="Clear"
        cancelLabel="Keep editing"
        onCancel={() => setConfirmingClear(false)}
        onConfirm={() => {
          setConfirmingClear(false);
          resetBill();
        }}
      >
        <p>Every line on the screen will be removed. Nothing has been saved yet.</p>
      </ConfirmDialog>
    </div>
  );
}

/** New Bill (SRS §10): the one screen that Edit Bill will also use. It starts once Settings have been read. */
export default function NewBillPage() {
  const { settings, settingsLoaded } = useAppState();
  if (!settingsLoaded) return <LoadingRow label="Loading settings…" />;
  return <NewBillForm settings={settings} />;
}
