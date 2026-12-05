import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import BillGrid from './BillGrid';

const MRP_LINE = {
  key: 1, itemId: 11, keepLineNo: null, name: 'Brake Pad', unit: 'Pcs', itemType: 'MRP',
  mrp: '500', discountPercent: '10', netRate: '', qty: '2',
};
const NET_LINE = {
  key: 2, itemId: 12, keepLineNo: null, name: 'Chain Set', unit: 'Box', itemType: 'NET_RATE',
  mrp: '', discountPercent: '', netRate: '923.4', qty: '1',
};
const FIGURES = { 1: { rate: 450, amount: 900 }, 2: { rate: 923.4, amount: 923.4 } };

function setup(props = {}) {
  const handlers = { onChangeCell: vi.fn(), onRemove: vi.fn(), onQtyEnter: vi.fn() };
  const view = render(<BillGrid lines={[MRP_LINE, NET_LINE]} figures={FIGURES} {...handlers} {...props} />);
  return { ...handlers, ...view };
}

const rowOf = (n) => screen.getAllByRole('row')[n]; // row 0 is the header

describe('BillGrid', () => {
  it('shows an MRP line in the columns of SRS 10.4 with the preview figures', () => {
    setup();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'S.No.', 'Item Name', 'Unit', 'MRP (₹)', 'Disc. (%)', 'Rate (₹)', 'Qty', 'Amount (₹)', 'Remove',
    ]);
    const row = within(rowOf(1));
    expect(row.getByText('1')).toBeInTheDocument();
    expect(row.getByText('Brake Pad')).toBeInTheDocument();
    expect(row.getByText('Pcs')).toBeInTheDocument();
    expect(row.getByLabelText('MRP of line 1')).toHaveValue('500');
    expect(row.getByLabelText('Discount % of line 1')).toHaveValue('10');
    expect(row.getByText('₹450.00')).toBeInTheDocument();
    expect(row.getByLabelText('Qty of line 1')).toHaveValue('2');
    expect(row.getByText('₹900.00')).toBeInTheDocument();
  });

  it('shows a Net Rate line with its rate in the MRP column, a dash for the discount and the same rate again', () => {
    setup();
    const row = within(rowOf(2));
    expect(row.getByLabelText('Net Rate of line 2')).toHaveValue('923.4');
    expect(row.queryByLabelText('Discount % of line 2')).not.toBeInTheDocument();
    expect(row.getByText('—')).toBeInTheDocument();
    expect(row.getAllByText('₹923.40')).toHaveLength(2); // Rate and Amount
  });

  it('puts a server message under the cell it names and marks only that cell', () => {
    setup({ fieldErrors: { 'lines[1].qty': 'must be greater than or equal to 1' } });
    const row = within(rowOf(2));
    expect(row.getByText('must be greater than or equal to 1')).toBeInTheDocument();
    expect(row.getByLabelText('Qty of line 2')).toHaveAttribute('aria-invalid', 'true');
    expect(within(rowOf(1)).getByLabelText('Qty of line 1')).not.toHaveAttribute('aria-invalid');
  });

  it('removes the line whose icon was pressed', () => {
    const { onRemove } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Remove line 2' }));
    expect(onRemove).toHaveBeenCalledWith(2);
  });

  it('keeps digits only in Qty and two decimals in the money boxes, and Enter in Qty reports back', () => {
    const { onChangeCell, onQtyEnter } = setup();
    fireEvent.change(screen.getByLabelText('Qty of line 1'), { target: { value: '1.5-a' } });
    expect(onChangeCell).toHaveBeenLastCalledWith(1, 'qty', '15');
    fireEvent.change(screen.getByLabelText('MRP of line 1'), { target: { value: '5a00.555' } });
    expect(onChangeCell).toHaveBeenLastCalledWith(1, 'mrp', '500.55');
    fireEvent.change(screen.getByLabelText('Net Rate of line 2'), { target: { value: '90.5' } });
    expect(onChangeCell).toHaveBeenLastCalledWith(2, 'netRate', '90.5');

    fireEvent.keyDown(screen.getByLabelText('Qty of line 1'), { key: 'Enter' });
    expect(onQtyEnter).toHaveBeenCalledTimes(1);
  });
});
