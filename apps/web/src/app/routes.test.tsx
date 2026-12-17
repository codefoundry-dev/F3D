import { UserRole } from '@forethread/shared-types/client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '@/features/auth/state/auth.store';

import { routes } from './routes';

// Only the address matters here, so leave out the real signed-in and guest pages.
vi.mock('@/shared/components/PrivateRoute', () => ({ PrivateRoute: () => <p>private page</p> }));
vi.mock('@/shared/components/GuestRoute', () => ({ GuestRoute: () => <p>guest page</p> }));

function open(address: string) {
  const router = createMemoryRouter(routes, { initialEntries: [address] });
  render(<RouterProvider router={router} />);
  return router;
}

describe('an address that matches no page', () => {
  beforeEach(() => useAuthStore.getState().clearAuth());

  it.each(['/no-such-page', '/rfqs/1/no-such-tab'])('shows "Page not found" for %s', (address) => {
    open(address);
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  });

  it.each([
    ['someone not signed in', null, '/'],
    ['a company admin', UserRole.COMPANY_ADMIN, '/'],
    ['a foreman', UserRole.FOREMAN, '/material-requests'],
  ])('takes %s back to their home page', async (_who, role, home) => {
    if (role) {
      const user = { id: 'u1', name: 'Test', email: 't@example.com', role, companyId: null };
      useAuthStore.getState().setAuth(user);
    }
    const router = open('/no-such-page');
    fireEvent.click(screen.getByRole('button', { name: 'Go to home page' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(home));
  });

  it('leaves real pages alone', () => {
    open('/rfqs');
    expect(screen.getByText('private page')).toBeInTheDocument();
  });
});
