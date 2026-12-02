import { useEffect, useState } from 'react';
import { billApi } from '../api/endpoints';
import { fieldErrorMap } from '../lib/errors';

const DELAY_MS = 150;
const EMPTY = { key: null, result: null, error: null, fieldErrors: {} };

/**
 * Live totals for the New Bill screen (P9-2): the bill is sent to POST /api/bills/preview and what comes
 * back is shown; the browser calculates nothing.
 *   body     the request body (a new object on every render is fine: it is compared by value)
 *   enabled  false skips the call and clears the answer
 * Returns { result, error, fieldErrors, pending }.
 *  - a call is sent 150 ms after the last change;
 *  - a request that is no longer current is aborted and its answer is ignored;
 *  - the last good result stays on screen while the next one is on its way, and after a failure;
 *  - pending is true from the change itself until its answer (or its failure) arrives.
 */
export function useBillPreview(body, enabled = true) {
  const key = enabled ? JSON.stringify(body) : null;
  const [state, setState] = useState(EMPTY);

  useEffect(() => {
    if (key === null) {
      setState(EMPTY);
      return undefined;
    }
    let current = true;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await billApi.preview(JSON.parse(key), { signal: controller.signal });
        if (current) setState({ key, result, error: null, fieldErrors: {} });
      } catch (error) {
        if (!current || error?.name === 'AbortError') return;
        setState((previous) => ({ key, result: previous.result, error, fieldErrors: fieldErrorMap(error) }));
      }
    }, DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [key]);

  return {
    result: state.result,
    error: state.error,
    fieldErrors: state.fieldErrors,
    pending: key !== null && state.key !== key,
  };
}
