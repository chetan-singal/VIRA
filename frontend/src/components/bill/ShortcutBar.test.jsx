import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BILL_KEYS } from '../../lib/billKeys';
import ShortcutBar from './ShortcutBar';

describe('ShortcutBar', () => {
  it('lists every key of the list and a click does what the key does', async () => {
    const onAction = vi.fn();
    render(<ShortcutBar onAction={onAction} disabled={{ save: true }} />);

    expect(screen.getAllByRole('button')).toHaveLength(BILL_KEYS.length);
    const user = userEvent.setup();
    for (const { key, label, action } of BILL_KEYS.filter((entry) => entry.action !== 'save')) {
      await user.click(screen.getByRole('button', { name: `${key} ${label}` }));
      expect(onAction).toHaveBeenLastCalledWith(action);
    }

    const save = screen.getByRole('button', { name: 'F8 Save' });
    expect(save).toBeDisabled();
    await user.click(save);
    expect(onAction).toHaveBeenCalledTimes(BILL_KEYS.length - 1);
  });
});
