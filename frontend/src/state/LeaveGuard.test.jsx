import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import Sidebar from '../layout/Sidebar';
import { LeaveGuardProvider, useLeaveGuard } from './LeaveGuard';

function BillScreen({ dirty }) {
  useLeaveGuard(dirty);
  return <div>Bill screen</div>;
}

function setup({ dirty }) {
  const onExit = vi.fn();
  render(
    <MemoryRouter initialEntries={['/bills/new']}>
      <LeaveGuardProvider>
        <Sidebar onExit={onExit} />
        <Routes>
          <Route path="/bills/new" element={<BillScreen dirty={dirty} />} />
          <Route path="/items" element={<div>Items screen</div>} />
          <Route path="*" element={<div>Somewhere else</div>} />
        </Routes>
      </LeaveGuardProvider>
    </MemoryRouter>,
  );
  return { onExit, user: userEvent.setup() };
}

const question = () => screen.queryByRole('dialog', { name: 'Leave this bill?' });

describe('LeaveGuard', () => {
  it('lets a menu click and Exit go straight through when nothing is unsaved', async () => {
    const { onExit, user } = setup({ dirty: false });

    await user.click(screen.getByRole('button', { name: 'Exit' }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(question()).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Items' }));
    expect(screen.getByText('Items screen')).toBeInTheDocument();
    expect(question()).not.toBeInTheDocument();
  });

  it('asks before a menu click leaves unsaved work, and Stay keeps the screen', async () => {
    const { user } = setup({ dirty: true });

    await user.click(screen.getByRole('link', { name: 'Items' }));
    expect(question()).toBeInTheDocument();
    expect(screen.getByText('Bill screen')).toBeInTheDocument();
    expect(screen.queryByText('Items screen')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Stay' }));
    expect(question()).not.toBeInTheDocument();
    expect(screen.getByText('Bill screen')).toBeInTheDocument();
  });

  it('goes where the click was going once Leave is chosen', async () => {
    const { user } = setup({ dirty: true });

    await user.click(screen.getByRole('link', { name: 'Items' }));
    await user.click(screen.getByRole('button', { name: 'Leave' }));

    expect(await screen.findByText('Items screen')).toBeInTheDocument();
    expect(question()).not.toBeInTheDocument();
  });

  it('asks before Exit and goes on to the exit confirmation only after Leave', async () => {
    const { onExit, user } = setup({ dirty: true });

    await user.click(screen.getByRole('button', { name: 'Exit' }));
    expect(question()).toBeInTheDocument();
    expect(onExit).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Leave' }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
