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
    previewPriceBookImport: vi.fn(),
    importPriceBook: vi.fn(),
  };
});

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const mockedVendors = mocked(apiClient.getCompanyVendors);
const mockedBranches = vi.mocked(apiClient.getVendorBranches);
const mockedPreview = mocked(apiClient.previewPriceBookFile);
const mockedChanges = mocked(apiClient.previewPriceBookImport);
const mockedImport = mocked(apiClient.importPriceBook);

const PREVIEW: apiClient.PriceBookFilePreviewDto = {
  fileName: 'rexel.csv',
  headers: ['Stock Code', 'Description', 'Net Price', 'UOM'],
  sampleRows: [['TPS25', '2.5mm TPS cable', '112.50', 'Roll']],
  rowCount: 3,
  suggestedMapping: { supplierCode: 'Stock Code', price: 'Net Price', unit: null },
};

const CHANGES: apiClient.PriceBookImportPreviewDto = {
  fileName: 'rexel.csv',
  priceBookId: 'book-1',
  rowCount: 9,
  changed: 3,
  created: 2,
  unchanged: 4,
  unmatched: 5,
  matched: 4,
  skipped: 1,
  unitNotRecognised: 0,
  notInFile: 7,
  skippedRows: [{ row: 4, supplierCode: 'X9', reason: 'INVALID_PRICE' }],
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
          <Route path="/settings/price-books" element={<p data-testid="books-page">books</p>} />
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
    mockedChanges.mockResolvedValue(CHANGES);
    mockedImport.mockResolvedValue(REPORT);
  });

  /** Sparky Direct (no branches), a file, the suggested columns: up to the preview. */
  async function reachPreview() {
    renderPage();
    await chooseVendor('Sparky Direct');
    fireEvent.change(screen.getByTestId('price-import-file'), { target: { files: [file] } });
    await waitFor(() => expect(mockedBranches).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('price-import-read'));
    await screen.findByTestId('price-import-step-mapping');
    fireEvent.click(screen.getByTestId('price-import-preview'));
    await screen.findByTestId('price-import-step-preview');
  }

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
    fireEvent.click(screen.getByTestId('price-import-preview'));

    // The preview is asked for with the same vendor, branch and columns.
    await screen.findByTestId('price-import-step-preview');
    const request = {
      file,
      vendorId: 'v-rexel',
      branchId: 'br-bne',
      mapping: { supplierCode: 'Stock Code', price: 'Net Price', unit: 'UOM' },
    };
    expect(mockedChanges.mock.calls[0][0]).toEqual(request);
    expect(mockedImport).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('price-import-run'));

    await screen.findByTestId('price-import-step-report');
    expect(mockedImport.mock.calls[0][0]).toEqual(request);
    expect(screen.getByTestId('price-import-report-matched')).toHaveTextContent('1');
    expect(screen.getByTestId('price-import-report-unmatched')).toHaveTextContent('1');
    expect(screen.getByTestId('price-import-report-skipped')).toHaveTextContent('1');
    expect(screen.getByTestId('price-import-skipped')).toHaveTextContent('Not a price');

    fireEvent.click(screen.getByTestId('price-import-open-unmatched'));
    expect(await screen.findByTestId('book-page')).toBeInTheDocument();
  });

  it('shows what the file would change before anything is saved', async () => {
    await reachPreview();

    expect(screen.getByTestId('price-import-preview-changed')).toHaveTextContent('3');
    expect(screen.getByTestId('price-import-preview-created')).toHaveTextContent('2');
    expect(screen.getByTestId('price-import-preview-unchanged')).toHaveTextContent('4');
    expect(screen.getByTestId('price-import-preview-unmatched')).toHaveTextContent('5');
    expect(screen.getByTestId('price-import-preview-kept')).toHaveTextContent(
      '7 prices in the Price Book are not in this file. They are kept.',
    );
    expect(screen.getByTestId('price-import-preview-skipped')).toHaveTextContent('1 row');
    expect(mockedImport).not.toHaveBeenCalled();
  });

  it('uses the same preview for the first import of a Price Book', async () => {
    mockedChanges.mockResolvedValue({
      ...CHANGES,
      priceBookId: null,
      changed: 0,
      created: 8,
      unchanged: 0,
      notInFile: 0,
    });
    await reachPreview();

    expect(screen.getByTestId('price-import-step-preview')).toHaveTextContent(
      'first price list for this vendor',
    );
    expect(screen.getByTestId('price-import-preview-created')).toHaveTextContent('8');
    expect(screen.queryByTestId('price-import-preview-kept')).not.toBeInTheDocument();
  });

  it('saves nothing when the preview is cancelled or sent back to the columns', async () => {
    await reachPreview();

    fireEvent.click(screen.getByTestId('price-import-back'));
    expect(screen.getByTestId('price-import-step-mapping')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('price-import-preview'));
    await screen.findByTestId('price-import-step-preview');

    fireEvent.click(screen.getByTestId('price-import-cancel'));
    expect(await screen.findByTestId('books-page')).toBeInTheDocument();
    expect(mockedImport).not.toHaveBeenCalled();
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

    fireEvent.click(screen.getByTestId('price-import-preview'));
    expect(screen.getByTestId('price-import-error')).toHaveTextContent(
      'Choose the column that holds the price',
    );
    expect(mockedChanges).not.toHaveBeenCalled();
    expect(mockedImport).not.toHaveBeenCalled();
  });

  it("shows the server's reason when the import is refused", async () => {
    mockedImport.mockRejectedValue(
      new apiClient.ApiRequestError({
        statusCode: 400,
        message: 'This vendor is not in your vendor list. Add it there first.',
      } as never),
    );
    await reachPreview();
    fireEvent.click(screen.getByTestId('price-import-run'));

    expect(await screen.findByTestId('price-import-error')).toHaveTextContent(
      'not in your vendor list',
    );
  });

  it("shows the server's reason when the preview is refused, and stays on the columns", async () => {
    mockedChanges.mockRejectedValue(
      new apiClient.ApiRequestError({
        statusCode: 400,
        message: 'This vendor has branches. Choose the branch these prices are for.',
      } as never),
    );
    renderPage();
    await chooseVendor('Sparky Direct');
    fireEvent.change(screen.getByTestId('price-import-file'), { target: { files: [file] } });
    await waitFor(() => expect(mockedBranches).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('price-import-read'));
    await screen.findByTestId('price-import-step-mapping');
    fireEvent.click(screen.getByTestId('price-import-preview'));

    expect(await screen.findByTestId('price-import-error')).toHaveTextContent('Choose the branch');
    expect(screen.getByTestId('price-import-step-mapping')).toBeInTheDocument();
  });
});
