import { lazyWithReload } from '@forethread/ui-components';
import { render, screen, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const chunkError = new TypeError(
  'Failed to fetch dynamically imported module: /assets/Page-old.js',
);
const reload = vi.fn();

function renderPage(load: Parameters<typeof lazyWithReload>[0]) {
  const Page = lazyWithReload(load);
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <Suspense fallback={<p>loading</p>}>
          <Page />
        </Suspense>
      ),
      errorElement: <p>error screen</p>,
    },
  ]);
  render(<RouterProvider router={router} />);
}

describe('lazyWithReload', () => {
  beforeEach(() => {
    sessionStorage.clear();
    reload.mockClear();
    vi.stubGlobal('location', { ...window.location, reload });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders the page when its chunk loads', async () => {
    renderPage(() => Promise.resolve({ default: () => <p>the page</p> }));
    expect(await screen.findByText('the page')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads once and keeps the loader up, not the error screen, when a chunk is gone', async () => {
    renderPage(() => Promise.reject(chunkError));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText('loading')).toBeInTheDocument();
    expect(screen.queryByText('error screen')).not.toBeInTheDocument();
  });

  it('shows the error screen instead of looping when the page still fails after a reload', async () => {
    sessionStorage.setItem('lazy-reloaded-at', String(Date.now() - 5_000));
    renderPage(() => Promise.reject(chunkError));
    expect(await screen.findByText('error screen')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload while offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderPage(() => Promise.reject(chunkError));
    expect(await screen.findByText('error screen')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });
});
