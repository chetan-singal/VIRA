import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import PricingChoiceDialog from './PricingChoiceDialog';

const LINE = { key: 1, itemId: 11, name: 'Brake Pad', itemType: 'MRP' };
const MRP_CHANGE = { cell: 'mrp', field: 'MRP', oldText: '500', newText: '550' };
const DISCOUNT_CHANGE = { cell: 'discountPercent', field: 'DISCOUNT_PERCENT', oldText: '10', newText: '15' };
const NET_CHANGE = { cell: 'netRate', field: 'NET_RATE', oldText: '923.4', newText: '900' };

function dialogFor(props = {}) {
  return (
    <PricingChoiceDialog
      line={LINE}
      change={MRP_CHANGE}
      billType="CASH"
      onSavePermanent={vi.fn().mockResolvedValue(undefined)}
      onThisBillOnly={vi.fn()}
      onCancel={vi.fn()}
      {...props}
    />
  );
}

function setup(props = {}) {
  const handlers = {
    onSavePermanent: vi.fn().mockResolvedValue(undefined),
    onThisBillOnly: vi.fn(),
    onCancel: vi.fn(),
    ...props,
  };
  const view = render(dialogFor(handlers));
  return { ...handlers, ...view, user: userEvent.setup() };
}

const button = (name) => screen.getByRole('button', { name });

describe('PricingChoiceDialog', () => {
  it('words the title, the sentence and the note after the field that changed', () => {
    const { rerender } = setup();
    let dialog = screen.getByRole('dialog', { name: 'Change MRP' });
    expect(dialog).toHaveTextContent('You changed the MRP of Brake Pad from ₹500 to ₹550.');
    expect(dialog).toHaveTextContent("Save Permanently changes this item's MRP for every future bill.");

    rerender(dialogFor({ change: DISCOUNT_CHANGE }));
    dialog = screen.getByRole('dialog', { name: 'Change Discount' });
    expect(dialog).toHaveTextContent('You changed the discount of Brake Pad from 10% to 15%.');
    expect(dialog).toHaveTextContent('Save Permanently stores this as the Cash discount for this item.');

    rerender(dialogFor({ line: { ...LINE, itemId: 12, name: 'Chain Set' }, change: NET_CHANGE, billType: 'PARTY' }));
    dialog = screen.getByRole('dialog', { name: 'Change Net Rate' });
    expect(dialog).toHaveTextContent('You changed the Net Rate of Chain Set from ₹923.4 to ₹900.');
    expect(dialog).toHaveTextContent('Save Permanently stores this as the Party Net Rate for this item.');
  });

  it('has three buttons in the order Save Permanently, This Bill Only, Cancel, and the focus is on This Bill Only', () => {
    setup();
    const names = within(screen.getByRole('dialog')).getAllByRole('button').map((b) => b.textContent).filter(Boolean);
    expect(names).toEqual(['Save Permanently', 'This Bill Only', 'Cancel']);
    expect(button('This Bill Only')).toHaveFocus();
  });

  it('Save Permanently, This Bill Only and Cancel each call their own handler', async () => {
    const { onSavePermanent, onThisBillOnly, onCancel, user } = setup();

    await user.click(button('This Bill Only'));
    expect(onThisBillOnly).toHaveBeenCalledTimes(1);
    await user.click(button('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSavePermanent).not.toHaveBeenCalled();

    await user.click(button('Save Permanently'));
    expect(onSavePermanent).toHaveBeenCalledTimes(1);
    expect(onThisBillOnly).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(button('Save Permanently')).toBeEnabled());
  });

  it('shows a spinner and locks the dialog while Save Permanently runs', async () => {
    let finish;
    const onSavePermanent = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    const { onCancel, user } = setup({ onSavePermanent });

    await user.click(button('Save Permanently'));

    expect(button('Save Permanently')).toBeDisabled();
    expect(button('Save Permanently').querySelector('.spinner')).not.toBeNull();
    expect(button('This Bill Only')).toBeDisabled();
    expect(button('Cancel')).toBeDisabled();
    expect(button('Close')).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();

    finish();
    await waitFor(() => expect(button('Cancel')).toBeEnabled());
    expect(button('Save Permanently').querySelector('.spinner')).toBeNull();
  });

  it('shows the refusal inside the dialog, stays open and can try again', async () => {
    const refusal = new ApiError({
      status: 400, code: 'VALIDATION_FAILED', message: 'Please correct the highlighted fields.',
      fieldErrors: [{ field: 'field', message: 'MRP does not apply to a NET_RATE item' }],
    });
    const onSavePermanent = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
    const { user } = setup({ onSavePermanent });

    await user.click(button('Save Permanently'));

    expect(await screen.findByText('MRP does not apply to a NET_RATE item')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Change MRP' })).toBeInTheDocument();
    expect(button('Save Permanently')).toBeEnabled();
    expect(button('Cancel')).toBeEnabled();
    expect(button('This Bill Only')).toHaveFocus(); // so Enter and Esc work again

    await user.click(button('Save Permanently'));
    await waitFor(() => expect(screen.queryByText('MRP does not apply to a NET_RATE item')).not.toBeInTheDocument());
    expect(onSavePermanent).toHaveBeenCalledTimes(2);
  });

  it('disables Save Permanently for a line without an item, says why, and Esc and Close mean Cancel', async () => {
    const { onSavePermanent, onThisBillOnly, onCancel, user } = setup({ line: { ...LINE, itemId: null } });
    const reason = 'This item no longer exists, so its price cannot be saved permanently.';

    expect(button('Save Permanently')).toBeDisabled();
    expect(button('Save Permanently')).toHaveAccessibleDescription(reason);
    expect(screen.getByRole('dialog')).toHaveTextContent(reason);
    expect(button('This Bill Only')).toBeEnabled();

    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    await user.click(button('Close'));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onSavePermanent).not.toHaveBeenCalled();
    expect(onThisBillOnly).not.toHaveBeenCalled();
  });
});
