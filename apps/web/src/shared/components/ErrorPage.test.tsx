import { reportClientError } from '@forethread/api-client';
import { render, screen, waitFor } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '@/features/auth/state/auth.store';

import { ErrorPage } from './ErrorPage';

vi.mock('@forethread/api-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reportClientError: vi.fn(() => Promise.resolve()),
}));

const report = vi.mocked(reportClientError);

function openPage(address: string, thrown: unknown, path = address) {
  function Page(): never {
    throw thrown;
  }
  const router = createMemoryRouter(
    [{ errorElement: <ErrorPage />, children: [{ path, element: <Page /> }] }],
    { initialEntries: [address] },
  );
  render(<RouterProvider router={router} />);
}

const reported = () => report.mock.calls[0][0];

describe('ErrorPage', () => {
  beforeEach(() => {
    report.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    useAuthStore.setState({ currentUser: null });
  });

  it('shows the error screen and reports the page, error and user once', async () => {
    useAuthStore.setState({ currentUser: { id: 'user-1' } as never });
    openPage('/rfqs/42', new TypeError('x is undefined'), '/rfqs/:id');

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(report).toHaveBeenCalledTimes(1);
    expect(reported()).toMatchObject({
      page: '/rfqs/42',
      message: 'TypeError: x is undefined',
      userId: 'user-1',
    });
    expect(reported().stack).toContain('x is undefined');
  });

  it.each([
    ['/po/s3cret/change-request', '/po/:token/change-request'],
    ['/invitation/s3cret', '/invitation/:token'],
    ['/Delivery/s3cret', '/Delivery/:token'],
    ['/request/s3cret', '/request/:code'],
  ])('removes the secret from %s', async (address, page) => {
    openPage(`${address}?token=s3cret`, new Error('failed to open s3cret'), address);

    await waitFor(() => expect(report).toHaveBeenCalled());
    expect(reported().page).toBe(page);
    expect(JSON.stringify(reported())).not.toContain('s3cret');
  });

  it('reports an address with no page as a 404', async () => {
    openPage('/no-such-page', new Error('unused'), '/other');
    await waitFor(() => expect(report).toHaveBeenCalled());
    expect(reported()).toMatchObject({ page: '/no-such-page', message: '404 Not Found' });
  });

  it('cuts long errors down to what the backend accepts', async () => {
    const error = new Error('m'.repeat(5000));
    error.stack = 's'.repeat(20000);
    openPage('/rfqs', error);
    await waitFor(() => expect(report).toHaveBeenCalled());
    expect(reported().message).toHaveLength(1000);
    expect(reported().stack).toHaveLength(8000);
  });

  it('still shows the error screen when the report cannot be sent', async () => {
    report.mockRejectedValueOnce(new Error('offline'));
    openPage('/rfqs', new Error('boom'));
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
  });
});
