import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { billApi, partyApi, pricingApi } from '../api/endpoints';
import AddItemDialog from '../components/bill/AddItemDialog';
import BillGrid from '../components/bill/BillGrid';
import BillTotals from '../components/bill/BillTotals';
import ChangeCustomerDialog from '../components/bill/ChangeCustomerDialog';
import ItemSearch from '../components/bill/ItemSearch';
import PartyPicker from '../components/bill/PartyPicker';
import PricingChoiceDialog from '../components/bill/PricingChoiceDialog';
import ShortcutBar from '../components/bill/ShortcutBar';
import { ChoiceGroup, DateInput } from '../components/form/inputs';
import Button from '../components/ui/Button';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { InlineAlert, LoadingRow } from '../components/ui/Feedback';
import { useToast } from '../components/ui/Toast';
import { useBillPreview } from '../hooks/useBillPreview';
import { applyQuote, lineFromItem, permanentBody, previewBody, pricedChange, saveBody } from '../lib/billLines';
import { billKeyAction } from '../lib/billKeys';
import { describeError, fieldErrorMap } from '../lib/errors';
import { todayIso } from '../lib/format';
import { useAppState } from '../state/AppState';
import { useLeaveGuard, useLeaveRequest } from '../state/LeaveGuard';

const SEARCH_ID = 'bill-item-search';
const DATE_ID = 'bill-date';
const CUSTOMER_ID = 'bill-customer';
const ROUND_OFF_ID = 'bill-round-off';
const BILL_TYPES = [
  { value: 'CASH', label: 'Cash Bill' },
  { value: 'PARTY', label: 'Party Bill' },
];
const PARTY_NOT_AVAILABLE = 'That party is not available, so New Bill opened with the default bill type from Settings.';

function freshForm(billType = 'CASH', party = null) {
  return { billId: null, billType, party, billDate: todayIso(), lines: [], roundOffText: '' };
}

const initialForm = (start) => freshForm(start.billType, start.party);

/** The customer a price is asked for: Cash, or the bill's party. */
function quoteParams(form, itemId) {
  return form.billType === 'PARTY' && form.party
    ? { itemId, customer: 'PARTY', partyId: form.party.id }
    : { itemId, customer: 'CASH' };
}

/** The form with the line that has this key replaced by change(line). */
function mapLine(form, key, change) {
  return { ...form, lines: form.lines.map((line) => (line.key === key ? change(line) : line)) };
}

function reducer(form, action) {
  switch (action.type) {
    case 'reset':
      return freshForm(action.billType);
    case 'setCustomer': // the lines stay unless the customer dialog sends them priced again
      return { ...form, billType: action.billType, party: action.party, lines: action.lines ?? form.lines };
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

function NewBillForm({ settings, start, startNotice }) {
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, dispatch] = useReducer(reducer, start, initialForm);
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
  const asking = useRef(false); // a pricing question has been raised and its popup is about to show or is showing
  const [pendingCustomer, setPendingCustomer] = useState(null); // { billType, party }: the new customer the dialog asks about
  const [notice, setNotice] = useState(startNotice);
  const [focusTarget, setFocusTarget] = useState({ n: 0, to: 'start' }); // an effect moves the cursor once the screen has updated

  const defaultBillType = settings.defaultBillType === 'PARTY' ? 'PARTY' : 'CASH';
  const partyBill = form.billType === 'PARTY';
  const needsParty = partyBill && !form.party; // the item search, the preview and Save wait for a party (P9-8)

  const preview = useBillPreview(previewBody(form), !needsParty);

  const requestLeave = useLeaveRequest();
  useLeaveGuard(form.lines.length > 0); // a bill with lines is unsaved work (OD-6)

  const loadNextNumber = useCallback(async (billType) => {
    try {
      const answer = await billApi.nextNumber(billType);
      setNextNo(answer.billNo);
    } catch {
      setNextNo(null); // the number is only for show: Save still works and the toast names the issued number
    }
  }, []);

  useEffect(() => { loadNextNumber(form.billType); }, [form.billType, loadNextNumber]);

  // Where the cursor goes: at the start and after a reset by the Settings choice (P9-15); in the item search after a
  // customer is chosen. On a Party Bill with no party the search is disabled, so the picker gets the cursor.
  useEffect(() => {
    const current = formRef.current;
    if (focusTarget.to === 'search') focusSearch();
    else if (settings.defaultFocusField === 'bill_date') document.getElementById(DATE_ID)?.focus();
    else if (current.billType === 'PARTY' && !current.party) document.getElementById(CUSTOMER_ID)?.focus();
    else focusSearch();
  }, [focusTarget, settings.defaultFocusField]);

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
  const canSave = form.lines.length > 0 && !needsParty && !preview.pending && !preview.error && !saving;

  // The popup asks about the cell that was just committed with a different value (SRS section 8).
  const pendingLine = pendingChange ? form.lines.find((line) => line.key === pendingChange.key) : undefined;
  const pendingPrice = pendingLine ? pricedChange(pendingLine, pendingChange.cell) : null;

  async function addItem(item) {
    setFailure(null);
    try {
      const quote = await pricingApi.quote(quoteParams(formRef.current, item.id));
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
    asking.current = true;
    setPendingChange({ key: line.key, cell });
  }

  // Closes the popup and puts the cursor in the box the user was heading for.
  function closePopup() {
    asking.current = false;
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
    if (!canSave || asking.current) return; // not while a pricing question is open or about to open
    const sent = form;
    setSaving(true);
    setFailure(null);
    try {
      const saved = await billApi.create(saveBody(sent));
      toast.success(`Bill ${saved.billNo} saved`);
      startOver(sent.billType);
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

  // Back to an empty bill with the Settings defaults and no party (P9-13). After a save the next number is read here
  // when the bill type stays the same; a change of type reads it by itself.
  function startOver(savedType) {
    dispatch({ type: 'reset', billType: defaultBillType });
    setFailure(null);
    asking.current = false;
    setPendingChange(null);
    setPendingCustomer(null);
    setNotice(null);
    setFocusRequest(null);
    if (savedType === defaultBillType) loadNextNumber(defaultBillType);
    setFocusTarget((t) => ({ n: t.n + 1, to: 'start' }));
  }

  function resetBill() {
    startOver(null);
  }

  // ---- the customer (SRS 10.1, P9-10) ----
  function changeBillType(next) {
    if (next === form.billType) return;
    if (next === 'PARTY') {
      dispatch({ type: 'setCustomer', billType: 'PARTY', party: null }); // the lines stay; the dialog opens once a party is picked
    } else if (form.lines.length === 0 || !form.party) {
      dispatch({ type: 'setCustomer', billType: 'CASH', party: null }); // no lines, or no party yet: the prices are still Cash prices
    } else {
      setPendingCustomer({ billType: 'CASH', party: null });
    }
  }

  function pickParty(party) {
    if (form.party && form.party.id === party.id) return;
    if (form.lines.length === 0) {
      dispatch({ type: 'setCustomer', billType: 'PARTY', party });
      setFocusTarget((t) => ({ n: t.n + 1, to: 'search' }));
    } else {
      setPendingCustomer({ billType: 'PARTY', party });
    }
  }

  // Reload sends the lines priced again; Keep sends none and the lines stay as they are.
  function applyCustomer(lines) {
    dispatch({ type: 'setCustomer', billType: pendingCustomer.billType, party: pendingCustomer.party, lines });
    setPendingCustomer(null);
    setFocusTarget((t) => ({ n: t.n + 1, to: 'search' }));
  }

  function clear() {
    if (form.lines.length > 0) setConfirmingClear(true);
    else resetBill();
  }

  function cancel() {
    requestLeave(() => navigate(location.key !== 'default' ? -1 : '/'));
  }

  // ---- the function keys (OD-4); the list is in lib/billKeys.js ----
  function focusCustomer() {
    if (formRef.current.billType === 'PARTY') document.getElementById(CUSTOMER_ID)?.focus();
    else document.querySelector('input[name="bill-type"]:checked')?.focus();
  }

  // F8 and the Save label do what the Save button does. A price box that is still being typed in is left first, so
  // that its pricing question is asked and the save waits for the answer (SRS section 8).
  function saveFromKey() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest('.nb-grid')) active.blur();
    save();
  }

  function runKey(action) {
    switch (action) {
      case 'search':
        if (needsParty) focusCustomer();
        else focusSearch();
        break;
      case 'customer':
        focusCustomer();
        break;
      case 'roundOff':
        document.getElementById(ROUND_OFF_ID)?.focus();
        break;
      case 'save':
        saveFromKey();
        break;
      case 'clear':
        clear();
        break;
      default:
        break;
    }
  }

  // One listener for the life of the screen; it always calls the latest runKey. While any popup is open the keys
  // belong to the popup.
  const keyRunner = useRef(runKey);
  keyRunner.current = runKey;
  useEffect(() => {
    function onKeyDown(event) {
      const action = billKeyAction(event);
      if (!action) return;
      event.preventDefault();
      if (event.repeat || document.querySelector('[role="dialog"]')) return;
      keyRunner.current(action);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="nb-page">
      {notice && <InlineAlert tone="warning">{notice}</InlineAlert>}
      <section className="nb-head" aria-label="Bill details">
        <div className="field">
          <label className="field-label" htmlFor="bill-no">Next bill no.</label>
          <input id="bill-no" className="input num" readOnly tabIndex={-1} value={nextNo ?? '—'} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor={DATE_ID}>Date</label>
          <DateInput id={DATE_ID} value={form.billDate} onChange={(event) => dispatch({ type: 'setDate', value: event.target.value })} />
        </div>
        <div className="field nb-type">
          <span className="field-label">Bill Type</span>
          <ChoiceGroup name="bill-type" label="Bill type" value={form.billType} options={BILL_TYPES} onChange={changeBillType} />
        </div>
        <div className="field nb-customer">
          <label className="field-label" htmlFor={CUSTOMER_ID}>Customer</label>
          {partyBill ? (
            <PartyPicker id={CUSTOMER_ID} value={form.party} onChange={pickParty} />
          ) : (
            <input id={CUSTOMER_ID} className="input" readOnly tabIndex={-1} value="Cash" />
          )}
        </div>
        <div className="nb-search">
          <div className="field nb-search-field">
            <label className="field-label" htmlFor={SEARCH_ID}>Search Item</label>
            <ItemSearch onPick={addItem} disabled={needsParty} />
          </div>
          <Button icon="plus" disabled={needsParty} onClick={() => setAdding(true)}>Add New Item</Button>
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
          <ShortcutBar onAction={runKey} disabled={{ save: !canSave }} />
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
          partyBill={partyBill}
          previousBalance={preview.result?.previousBalance}
          totalDue={preview.result?.totalDue}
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
      {pendingCustomer && (
        <ChangeCustomerDialog
          lines={form.lines}
          from={form.billType === 'PARTY' && form.party ? form.party.label : 'Cash'}
          to={pendingCustomer.party ? pendingCustomer.party.label : 'Cash'}
          target={{ billType: pendingCustomer.billType, partyId: pendingCustomer.party ? pendingCustomer.party.id : null }}
          onReload={applyCustomer}
          onKeep={() => applyCustomer(undefined)}
          onCancel={() => setPendingCustomer(null)}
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

/**
 * New Bill (SRS §10): the one screen that Edit Bill will also use. It starts once Settings have been read and, when
 * the address carries ?partyId= (the party page's New Bill link), once that party has been looked up (P9-14).
 */
export default function NewBillPage() {
  const { settings, settingsLoaded } = useAppState();
  const [searchParams] = useSearchParams();
  const linkedPartyId = useRef(searchParams.get('partyId')).current; // read once
  const [link, setLink] = useState({ loading: linkedPartyId !== null, party: null, notice: null });

  useEffect(() => {
    if (linkedPartyId === null) return undefined;
    let current = true;
    const id = Number(linkedPartyId);
    const lookup = Number.isInteger(id) && id > 0 ? partyApi.get(id) : Promise.resolve(null);
    lookup
      .then((party) => {
        if (!current) return;
        const usable = Boolean(party) && !party.deleted;
        setLink({ loading: false, party: usable ? { id: party.id, label: party.name } : null, notice: usable ? null : PARTY_NOT_AVAILABLE });
      })
      .catch((error) => {
        if (!current) return;
        const notice = error?.status === 404
          ? PARTY_NOT_AVAILABLE
          : `${describeError(error)} New Bill opened with the default bill type from Settings.`;
        setLink({ loading: false, party: null, notice });
      });
    return () => { current = false; };
  }, [linkedPartyId]);

  const defaultBillType = settings.defaultBillType === 'PARTY' ? 'PARTY' : 'CASH';
  const start = useMemo(
    () => ({ billType: link.party ? 'PARTY' : defaultBillType, party: link.party }),
    [link.party, defaultBillType],
  );

  if (!settingsLoaded) return <LoadingRow label="Loading settings…" />;
  if (link.loading) return <LoadingRow label="Loading party…" />;
  return <NewBillForm settings={settings} start={start} startNotice={link.notice} />;
}
