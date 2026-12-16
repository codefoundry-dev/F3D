import { ApiRequestError } from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '@/features/auth/state/auth.store';
import { clearReturnPath, readReturnPath, saveReturnPath } from '@/shared/auth/returnPath';

import ScanRequestPage from './ScanRequestPage';

const mockResolve = vi.hoisted(() => vi.fn());

vi.mock('@forethread/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@forethread/api-client')>()),
  resolveProjectRequestCode: mockResolve,
}));
vi.mock('@/features/auth/services/auth.service', () => ({ useCheckAuth: () => undefined }));

function signIn() {
  useAuthStore.getState().setAuth({
    id: 'u1',
    name: 'Fay Foreman',
    email: 'f@example.com',
    role: 'FOREMAN',
    companyId: 'c1',
  });
}

function renderScan() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/request/abc']}>
        <Routes>
          <Route path="/request/:code" element={<ScanRequestPage />} />
          <Route path="/login" element={<div>login-page</div>} />
          <Route path="/material-requests/jobs/p1/new" element={<div>wizard-p1</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ScanRequestPage', () => {
  beforeEach(() => {
    mockResolve.mockReset();
    clearReturnPath();
    useAuthStore.getState().clearAuth();
  });

  it('sends a signed-out person to sign in and remembers the scan', () => {
    renderScan();
    expect(screen.getByText('login-page')).toBeInTheDocument();
    expect(readReturnPath()).toBe('/request/abc');
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it('opens the request wizard for the project and forgets the return path', async () => {
    signIn();
    saveReturnPath('/request/abc');
    mockResolve.mockResolvedValue({ projectId: 'p1' });
    renderScan();
    expect(await screen.findByText('wizard-p1')).toBeInTheDocument();
    expect(mockResolve).toHaveBeenCalledWith('abc', expect.anything());
    expect(readReturnPath()).toBeNull();
  });

  it.each([
    [404, 'mr-scan-inactive'],
    [403, 'mr-scan-noAccess'],
  ])('explains a %i', async (statusCode, testId) => {
    signIn();
    mockResolve.mockRejectedValue(new ApiRequestError({ message: 'x', statusCode }));
    renderScan();
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
  });

  it('can try again after a connection failure', async () => {
    signIn();
    mockResolve
      .mockRejectedValueOnce(new ApiRequestError({ message: 'x', statusCode: 0 }))
      .mockResolvedValueOnce({ projectId: 'p1' });
    renderScan();
    await screen.findByTestId('mr-scan-failed');
    fireEvent.click(screen.getByRole('button'));
    expect(await screen.findByText('wizard-p1')).toBeInTheDocument();
  });
});
