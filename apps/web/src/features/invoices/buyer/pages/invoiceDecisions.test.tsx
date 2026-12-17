const api = vi.hoisted(() => ({
  approveInvoice: vi.fn(() => Promise.resolve()),
  rejectInvoice: vi.fn(() => Promise.resolve()),
  bulkApproveInvoices: vi.fn(() => Promise.resolve()),
}));

vi.mock('@forethread/api-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...api,
}));

import {
  useApproveInvoice,
  useBulkApproveInvoices,
  useRejectInvoice,
} from '@forethread/invoice-shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';

describe('invoice decisions refresh the approver panel (FOR-427)', () => {
  it.each([
    ['approve', () => useApproveInvoice(), { id: 'inv-1' }],
    ['reject', () => useRejectInvoice(), { id: 'inv-1' }],
    ['bulk approve', () => useBulkApproveInvoices(), ['inv-1']],
  ])('%s', async (_name, hook, input) => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () => hook() as { mutateAsync: (v: unknown) => Promise<unknown> },
      {
        wrapper,
      },
    );

    await act(() => result.current.mutateAsync(input));

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['approver-pool', 'INVOICE'] });
  });
});
