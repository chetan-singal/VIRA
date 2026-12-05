import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import BillTotals from './BillTotals';

const TOTALS = {
  lineCount: 3, totalQty: 7, totalMrp: 3500, totalDiscount: 350, netAmount: 3150.4,
  autoRoundOff: -0.4, roundOff: -0.4, grandTotal: 3150,
};

function setup(props = {}) {
  const handlers = { onRoundOffChange: vi.fn(), onAuto: vi.fn() };
  const view = render(<BillTotals totals={TOTALS} roundOffText="" {...handlers} {...props} />);
  return { ...handlers, ...view };
}

const valueOf = (label) => screen.getByText(label).nextElementSibling;

describe('BillTotals', () => {
  it('shows every figure the preview sent', () => {
    setup();
    expect(valueOf('Total Items')).toHaveTextContent('3');
    expect(valueOf('Total Quantity')).toHaveTextContent('7');
    expect(valueOf('Total MRP')).toHaveTextContent('₹3,500.00');
    expect(valueOf('Total Discount')).toHaveTextContent('₹350.00');
    expect(valueOf('Net Amount')).toHaveTextContent('₹3,150.40');
    expect(screen.getByLabelText('Round Off')).toHaveValue('-0.40');
    expect(valueOf('Grand Total')).toHaveTextContent('₹3,150.00');
  });

  it('a typed Round Off is reported as text, and Auto is enabled only while it is manual', () => {
    const { onRoundOffChange, onAuto, rerender } = setup();
    expect(screen.getByRole('button', { name: 'Auto' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Round Off'), { target: { value: '1.6' } });
    expect(onRoundOffChange).toHaveBeenLastCalledWith('1.6');
    fireEvent.change(screen.getByLabelText('Round Off'), { target: { value: '-2.345x' } });
    expect(onRoundOffChange).toHaveBeenLastCalledWith('-2.34');

    rerender(<BillTotals totals={TOTALS} roundOffText="1.6" onRoundOffChange={onRoundOffChange} onAuto={onAuto} />);
    expect(screen.getByLabelText('Round Off')).toHaveValue('1.6');
    fireEvent.click(screen.getByRole('button', { name: 'Auto' }));
    expect(onAuto).toHaveBeenCalledTimes(1);
  });

  it('dims the figures while a newer answer is on its way', () => {
    const { container, rerender } = setup({ pending: true });
    expect(container.querySelector('.nb-totals-panel')).toHaveClass('is-pending');

    rerender(<BillTotals totals={TOTALS} roundOffText="" pending={false} onRoundOffChange={() => {}} onAuto={() => {}} />);
    expect(container.querySelector('.nb-totals-panel')).not.toHaveClass('is-pending');
  });

  it('shows dashes before the first answer and the server message under Round Off', () => {
    const { rerender } = setup({ totals: undefined });
    expect(screen.getAllByText('—')).toHaveLength(6);
    expect(screen.getByLabelText('Round Off')).toHaveValue('');

    rerender(
      <BillTotals totals={TOTALS} roundOffText="99999" roundOffError="Must be between -9,999.99 and 9,999.99" onRoundOffChange={() => {}} onAuto={() => {}} />,
    );
    expect(screen.getByText('Must be between -9,999.99 and 9,999.99')).toBeInTheDocument();
    expect(screen.getByLabelText('Round Off')).toHaveAttribute('aria-invalid', 'true');
  });
});
