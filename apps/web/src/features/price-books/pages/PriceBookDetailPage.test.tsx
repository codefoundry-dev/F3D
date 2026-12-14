import * as apiClient from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import PriceBookDetailPage from './PriceBookDetailPage';

vi.mock('@forethread/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof apiClient>();
  return { ...actual, getPriceBook: vi.fn(), getPriceBookRows: vi.fn() };
});

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const mockedBook = mocked(apiClient.getPriceBook);
const mockedRows = vi.mocked(apiClient.getPriceBookRows);

const BOOK: apiClient.PriceBookDetailDto = {
  id: 'book-1',
  vendor: { id: 'v-rexel', name: 'Rexel' },
  branch: { id: 'br-bne', name: 'Brisbane', code: 'BNE' },
  rowCount: 2,
  matchedCount: 1,
  unmatchedCount: 1,
  lastImportAt: '2026-12-14T10:00:00.000Z',
  updatedAt: '2026-12-14T10:00:00.000Z',
  lastImport: null,
};

const MATCHED: apiClient.PriceBookRowDto = {
  id: 'r-1',
  supplierCode: 'TPS25',
  price: '112.50',
  unit: 'roll',
  item: { id: 'm-1', internalId: 'FT-000123', name: '2.5mm TPS cable 100m' },
  updatedAt: '2026-12-14T10:00:00.000Z',
};
const UNMATCHED: apiClient.PriceBookRowDto = {
  id: 'r-2',
  supplierCode: 'ZZ-99',
  price: '3.20',
  unit: null,
  item: null,
  updatedAt: '2026-12-14T10:00:00.000Z',
};

const page = (items: apiClient.PriceBookRowDto[]): apiClient.PriceBookRowsDto => ({
  items,
  meta: { page: 1, limit: 50, total: items.length, totalPages: 1 },
  counts: { ALL: 2, MATCHED: 1, UNMATCHED: 1 },
});

function renderPage(url: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/settings/price-books/:id" element={<PriceBookDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PriceBookDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedBook.mockResolvedValue(BOOK);
    mockedRows.mockImplementation((_id: string, params?: apiClient.PriceBookRowsQueryParams) =>
      Promise.resolve(
        page(
          params?.view === 'UNMATCHED'
            ? [UNMATCHED]
            : params?.view === 'MATCHED'
              ? [MATCHED]
              : [MATCHED, UNMATCHED],
        ),
      ),
    );
  });

  it('lists each price with Internal ID, item name, vendor code, unit and price', async () => {
    renderPage('/settings/price-books/book-1');

    expect(await screen.findByRole('heading', { name: 'Rexel · Brisbane' })).toBeInTheDocument();
    await screen.findByText('2.5mm TPS cable 100m');
    const rows = screen.getAllByTestId('price-book-row');
    expect(rows[0]).toHaveTextContent('FT-000123');
    expect(rows[0]).toHaveTextContent('TPS25');
    expect(rows[0]).toHaveTextContent('112.50');
    expect(rows[1]).toHaveTextContent('ZZ-99');
    expect(rows[1]).toHaveTextContent('Not matched');
    expect(screen.getByTestId('price-book-view-UNMATCHED')).toHaveTextContent('Unmatched (1)');
  });

  it('opens on the unmatched list when the link asks for it, and switches views', async () => {
    renderPage('/settings/price-books/book-1?view=UNMATCHED');

    await screen.findByText('ZZ-99');
    expect(mockedRows).toHaveBeenCalledWith(
      'book-1',
      expect.objectContaining({ view: 'UNMATCHED' }),
    );
    expect(screen.queryByText('TPS25')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('price-book-view-MATCHED'));
    await screen.findByText('TPS25');
    await waitFor(() => expect(screen.queryByText('ZZ-99')).not.toBeInTheDocument());
  });

  it('says so when the book cannot be loaded (for example, another company’s)', async () => {
    mockedBook.mockRejectedValue(new Error('404'));
    renderPage('/settings/price-books/someone-elses');
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
  });
});
