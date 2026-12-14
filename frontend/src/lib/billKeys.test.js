import { describe, expect, it } from 'vitest';
import { BILL_KEYS, billKeyAction } from './billKeys';

describe('billKeys', () => {
  it('maps each key of the list to its action', () => {
    expect(BILL_KEYS.map(({ key, action }) => [key, action])).toEqual([
      ['F2', 'search'], ['F3', 'customer'], ['F4', 'roundOff'], ['F8', 'save'], ['F9', 'clear'],
    ]);
    BILL_KEYS.forEach(({ key, action }) => expect(billKeyAction({ key })).toBe(action));
  });

  it('never takes F5, F11, F12 or Esc', () => {
    ['F5', 'F11', 'F12', 'Escape', 'Enter', 'a'].forEach((key) => expect(billKeyAction({ key })).toBeNull());
  });

  it('leaves a key alone when Ctrl, Alt, Shift or Meta is held', () => {
    ['ctrlKey', 'altKey', 'shiftKey', 'metaKey'].forEach((modifier) => {
      expect(billKeyAction({ key: 'F8', [modifier]: true })).toBeNull();
    });
  });
});
