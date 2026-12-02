import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { billApi } from '../api/endpoints';
import { useBillPreview } from './useBillPreview';

vi.mock('../api/endpoints', () => ({ billApi: { preview: vi.fn() } }));

const answer = (grandTotal) => ({ lines: [], totals: { grandTotal }, previousBalance: null, totalDue: null });

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function wait(ms) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  billApi.preview.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useBillPreview', () => {
  it('sends one request 150 ms after the last of three quick changes', async () => {
    billApi.preview.mockResolvedValue(answer(450));
    const { result, rerender } = renderHook(({ body }) => useBillPreview(body), { initialProps: { body: { n: 1 } } });
    expect(result.current.pending).toBe(true);

    await wait(100);
    rerender({ body: { n: 2 } });
    await wait(100);
    rerender({ body: { n: 3 } });
    await wait(149);
    expect(billApi.preview).not.toHaveBeenCalled();

    await wait(1);
    expect(billApi.preview).toHaveBeenCalledTimes(1);
    expect(billApi.preview.mock.calls[0][0]).toEqual({ n: 3 });
    expect(result.current.result).toEqual(answer(450));
    expect(result.current.pending).toBe(false);
  });

  it('ignores an older answer that arrives after a newer one', async () => {
    const first = deferred();
    const second = deferred();
    billApi.preview.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result, rerender } = renderHook(({ body }) => useBillPreview(body), { initialProps: { body: { n: 1 } } });

    await wait(150);
    expect(billApi.preview).toHaveBeenCalledTimes(1);
    rerender({ body: { n: 2 } });
    expect(result.current.pending).toBe(true);
    await wait(150);
    expect(billApi.preview).toHaveBeenCalledTimes(2);

    await act(async () => {
      second.resolve(answer(2));
    });
    expect(result.current.result).toEqual(answer(2));
    expect(result.current.pending).toBe(false);

    await act(async () => {
      first.resolve(answer(1));
    });
    expect(result.current.result).toEqual(answer(2));
  });

  it('a 400 gives field errors keyed like lines[0].qty and keeps the last good result', async () => {
    const refused = new ApiError({
      status: 400,
      code: 'VALIDATION_FAILED',
      message: 'Please correct the highlighted fields.',
      fieldErrors: [{ field: 'lines[0].qty', message: 'must be greater than or equal to 1' }],
    });
    billApi.preview.mockResolvedValueOnce(answer(450)).mockRejectedValueOnce(refused);
    const { result, rerender } = renderHook(({ body }) => useBillPreview(body), { initialProps: { body: { n: 1 } } });

    await wait(150);
    expect(result.current.result).toEqual(answer(450));
    expect(result.current.fieldErrors).toEqual({});

    rerender({ body: { n: 2 } });
    await wait(150);
    expect(result.current.fieldErrors).toEqual({ 'lines[0].qty': 'must be greater than or equal to 1' });
    expect(result.current.error).toBe(refused);
    expect(result.current.result).toEqual(answer(450));
    expect(result.current.pending).toBe(false);
  });
});
