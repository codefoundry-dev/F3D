import * as apiClient from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '@/features/auth/state/auth.store';

import ImportPriceBookPage from './ImportPriceBookPage';

vi.mock('@forethread/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof apiClient>();
  return {
    ...actual,
    getCompanyVendors: vi.fn(),
    getVendorBranches: vi.fn(),
    previewPriceBookFile: vi.fn(),
    importPriceBook: vi.fn(),
  };
});

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const mockedVendors = mocked(apiClient.getCompanyVendors);
const mockedBranches = vi.mocked(apiClient.getVendorBranches);
const mockedPreview = mocked(apiClient.previewPriceBookFile);
const mockedImport = mocked(apiClient.importPriceBook);

const PREVIEW: apiClient.PriceBookFilePreviewDto = {
  fileName: 'rexel.csv',
  headers: ['Stock Code', 'Description', 'Net Price', 'UOM'],
  sampleRows: [['TPS25', '2.5mm TPS cable', '112.50', 'Roll']],
  rowCount: 3,
  suggestedMapping: { supplierCode: 'Stock Code', price: 'Net Price', unit: null },
};

const REPORT: apiClient.PriceBookImportDto = {
  id: 'imp-1',
  priceBookId: 'book-1',
  fileName: 'rexel.csv',
  rowCount: 3,
  matched: 1,
  unmatched: 1,
  created: 2,
  updated: 0,
  unchanged: 0,
  skipped: 1,
  unitNotRecognised: 0,
  skippedRows: [{ row: 4, supplierCode: 'X9', reason: 'INVALID_PRICE' }],
  createdAt: '2026-12-14T10:00:00.000Z',
};

const branch = (id: string, name: string, code: string) =>
  ({ id, name, code }) as unknown as apiClient.VendorBranch;

const file = new File(['Stock Code,Net Price\nTPS25,112.50'], 'rexel.csv', { type: 'text/csv' });

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/settings/price-books/import']}>
        <Routes>
          <Route path="/settings/price-books/import" element={<ImportPriceBookPage />} />
          <Route path="/settings/price-books/:id" element={<p data-testid="book-page">book</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function chooseVendor(name: string) {
  fireEvent.click(within(screen.getByTestId('price-import-vendor')).getByRole('button'));
  fireEvent.click(await screen.findByRole('option', { name }));
}

describe('ImportPriceBookPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({
      currentUser: { id: 'u-1', companyId: 'comp-1' } as never,
    });
    mockedVendors.mockResolvedValue([
      { id: 'v-rexel', legalName: 'Rexel' },
      { id: 'v-sparky', legalName: 'Sparky Direct' },
    ]);
    mockedBranches.mockImplementation((vendorId: string) =>
      Promise.resolve(
        vendorId === 'v-rexel'
          ? [branch('br-bne', 'Brisbane', 'BNE'), branch('br-syd', 'Sydney', 'SYD')]
          : [],
      ),
    );
    mockedPreview.mockResolvedValue(PREVIEW);
    mockedImport.mockResolvedValue(REPORT);
  });

  it('asks for a vendor, then a branch when the vendor has them, then a file', async () => {
    renderPage();

    fireEvent.click(screen.getByTestId('price-import-read'));
    expect(screen.getByTestId('price-import-error')).toHaveTextContent('Choose a vendor');

    await chooseVendor('Rexel');
    await screen.findByTestId('price-import-branch');
    fireEvent.click(screen.getByTestId('price-import-read'));
    expect(screen.getByTestId('price-import-error')).toHaveTextContent('Choose a branch');

    fireEvent.click(within(screen.getByTestId('price-import-branch')).getByRole('button'));
    fireEvent.click(await screen.findByRole('option', { name: 'Brisbane (BNE)' }));
    fireEvent.click(screen.getByTestId('price-import-read'));
    expect(screen.getByTestId('price-import-error')).toHaveTextContent('Choose a CSV file');
    expect(mockedPreview).not.toHaveBeenCalled();
  });

  it('does not ask for a branch when the vendor has none', async () => {
    renderPage();
    await chooseVendor('Sparky Direct');
    await waitFor(() => expect(mockedBranches).toHaveBeenCalledWith('v-sparky'));
    expect(screen.queryByTestId('price-import-branch')).not.toBeInTheDocument();
  });

  it('maps the columns, imports for the chosen branch and reports matched and unmatched rows', async () => {
    renderPage();
    await chooseVendor('Rexel');
    await screen.findByTestId('price-import-branch');
    fireEvent.click(within(screen.getByTestId('price-import-branch')).getByRole('button'));
    fireEvent.click(await screen.findByRole('option', { name: 'Brisbane (BNE)' }));
    fireEvent.change(screen.getByTestId('price-import-file'), { target: { files: [file] } });
    fireEvent.click(screen.getByTestId('price-import-read'));

    await screen.findByTestId('price-import-step-mapping');
    expect(screen.getByTestId('price-import-map-supplierCode')).toHaveTextContent('Stock Code');
    expect(screen.getByTestId('price-import-map-price')).toHaveTextContent('Net Price');
    expect(screen.getByTestId('price-import-sample')).toHaveTextContent('2.5mm TPS cable');

    // The unit column was not guessed: map it by hand.
    fireEvent.click(within(screen.getByTestId('price-import-map-unit')).getByRole('button'));
    fireEvent.click(await screen.findByRole('option', { name: 'UOM' }));
    fireEvent.click(screen.getByTestId('price-import-run'));

    await screen.findByTestId('price-import-step-report');
    expect(mockedImport.mock.calls[0][0]).toEqual({
      file,
      vendorId: 'v-rexel',
      branchId: 'br-bne',
      mapping: { supplierCode: 'Stock Code', price: 'Net Price', unit: 'UOM' },
    });
    expect(screen.getByTestId('price-import-report-matched')).toHaveTextContent('1');
    expect(screen.getByTestId('price-import-report-unmatched')).toHaveTextContent('1');
    expect(screen.getByTestId('price-import-report-skipped')).toHaveTextContent('1');
    expect(screen.getByTestId('price-import-skipped')).toHaveTextContent('Not a price');

    fireEvent.click(screen.getByTestId('price-import-open-unmatched'));
    expect(await screen.findByTestId('book-page')).toBeInTheDocument();
  });

  it('will not import without the code and price columns', async () => {
    mockedPreview.mockResolvedValue({
      ...PREVIEW,
      suggestedMapping: { supplierCode: 'Stock Code', price: null, unit: null },
    });
    renderPage();
    await chooseVendor('Sparky Direct');
    fireEvent.change(screen.getByTestId('price-import-file'), { target: { files: [file] } });
    await waitFor(() => expect(mockedBranches).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('price-import-read'));
    await screen.findByTestId('price-import-step-mapping');

    fireEvent.click(screen.getByTestId('price-import-run'));
    expect(screen.getByTestId('price-import-error')).toHaveTextContent(
      'Choose the column that holds the price',
    );
    expect(mockedImport).not.toHaveBeenCalled();
  });

  it("shows the server's reason when the import is refused", async () => {
    mockedImport.mockRejectedValue(
      new apiClient.ApiRequestError({
        statusCode: 400,
        message: 'This vendor is not in your vendor list. Add it there first.',
      } as never),
    );
    renderPage();
    await chooseVendor('Sparky Direct');
    fireEvent.change(screen.getByTestId('price-import-file'), { target: { files: [file] } });
    await waitFor(() => expect(mockedBranches).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('price-import-read'));
    await screen.findByTestId('price-import-step-mapping');
    fireEvent.click(screen.getByTestId('price-import-run'));

    expect(await screen.findByTestId('price-import-error')).toHaveTextContent(
      'not in your vendor list',
    );
  });
});
