import * as apiClient from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import LoadSupplierListingsPage from './LoadSupplierListingsPage';

vi.mock('@forethread/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof apiClient>();
  return {
    ...actual,
    getCompanies: vi.fn(),
    getSupplierListingLoads: vi.fn(),
    getSupplierListingMatches: vi.fn(),
    startSupplierListingMatch: vi.fn(),
    previewSupplierListingLoad: vi.fn(),
    runSupplierListingLoad: vi.fn(),
  };
});

const permissionSet = { current: new Set<string>() };
vi.mock('@/shared/role', () => ({
  usePermissions: () => ({
    permissions: permissionSet.current,
    has: (k: string) => permissionSet.current.has(k),
  }),
}));

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const mockedCompanies = mocked(apiClient.getCompanies);
const mockedOverview = mocked(apiClient.getSupplierListingLoads);
const mockedPreview = mocked(apiClient.previewSupplierListingLoad);
const mockedRun = mocked(apiClient.runSupplierListingLoad);

const PREVIEW: apiClient.SupplierListingLoadPreviewDto = {
  fileName: 'uniquip.csv',
  headers: ['Item code', 'Description', 'UOM', 'Notes'],
  sampleRows: [['TC25', 'Coupling 25mm Grey', 'Each', 'x']],
  rowCount: 616,
  suggestedMapping: {
    supplierCode: 'Item code',
    productName: 'Description',
    sellingUnit: 'UOM',
    manufacturer: null,
    manufacturerPartNumber: null,
    barcode: null,
    imageUrl: null,
  },
};

const REPORT: apiClient.SupplierListingLoadDto = {
  id: 'load-1',
  supplier: { id: 'v-uni', name: 'Uniquip' },
  source: 'WEBSITE',
  fileName: 'uniquip.csv',
  rowCount: 616,
  created: 600,
  updated: 10,
  unchanged: 3,
  skipped: 3,
  unitNotRecognised: 2,
  skippedRows: [
    { row: 7, supplierCode: null, reason: 'NO_CODE' },
    { row: 9, supplierCode: 'TC25', reason: 'DUPLICATE_CODE' },
  ],
  createdAt: '2026-12-11T10:00:00.000Z',
};

const file = new File(['Item code,Description\nTC25,Coupling'], 'uniquip.csv', {
  type: 'text/csv',
});

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <LoadSupplierListingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function chooseSupplierAndFile() {
  fireEvent.click(within(screen.getByTestId('listing-load-supplier')).getByRole('button'));
  fireEvent.click(await screen.findByRole('option', { name: 'Uniquip' }));
  fireEvent.change(screen.getByTestId('listing-load-file'), { target: { files: [file] } });
}

describe('LoadSupplierListingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissionSet.current = new Set(['material.manageSupplierListings']);
    mockedCompanies.mockResolvedValue({
      items: [{ id: 'v-uni', legalName: 'Uniquip' }],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    mockedOverview.mockResolvedValue({ loads: [], suppliers: [] });
    mocked(apiClient.getSupplierListingMatches).mockResolvedValue({
      runs: [],
      aiAvailable: true,
      unmatched: 0,
      heldForReview: 0,
    });
    mockedPreview.mockResolvedValue(PREVIEW);
    mockedRun.mockResolvedValue(REPORT);
  });

  it('is closed to anyone who cannot manage supplier listings', () => {
    permissionSet.current = new Set();
    renderPage();

    expect(screen.getByRole('alert')).toHaveTextContent('Only the super admin');
    expect(screen.queryByTestId('listing-load-step-file')).not.toBeInTheDocument();
    expect(mockedOverview).not.toHaveBeenCalled();
  });

  it('asks for a supplier and a file before reading anything', async () => {
    renderPage();

    fireEvent.click(screen.getByTestId('listing-load-read'));
    expect(screen.getByTestId('listing-load-error')).toHaveTextContent('Choose a supplier');

    fireEvent.click(within(screen.getByTestId('listing-load-supplier')).getByRole('button'));
    fireEvent.click(await screen.findByRole('option', { name: 'Uniquip' }));
    fireEvent.click(screen.getByTestId('listing-load-read'));
    expect(screen.getByTestId('listing-load-error')).toHaveTextContent('Choose a file');
    expect(mockedPreview).not.toHaveBeenCalled();
  });

  it('reads the file, shows the suggested mapping, loads it and shows the report', async () => {
    renderPage();
    await chooseSupplierAndFile();
    fireEvent.click(screen.getByTestId('listing-load-source-WEBSITE'));
    fireEvent.click(screen.getByTestId('listing-load-read'));

    await screen.findByTestId('listing-load-step-mapping');
    expect(mockedPreview.mock.calls[0][0]).toBe(file);
    expect(screen.getByTestId('listing-load-mapping-intro')).toHaveTextContent(
      'uniquip.csv has 616 rows',
    );
    expect(screen.getByTestId('listing-load-map-supplierCode')).toHaveTextContent('Item code');
    expect(screen.getByTestId('listing-load-map-productName')).toHaveTextContent('Description');
    expect(screen.getByTestId('listing-load-map-barcode')).toHaveTextContent('Not in this file');
    expect(screen.getByTestId('listing-load-sample')).toHaveTextContent('Coupling 25mm Grey');

    // Map one more column by hand.
    fireEvent.click(within(screen.getByTestId('listing-load-map-barcode')).getByRole('button'));
    fireEvent.click(await screen.findByRole('option', { name: 'Notes' }));
    fireEvent.click(screen.getByTestId('listing-load-run'));

    await screen.findByTestId('listing-load-step-report');
    expect(mockedRun.mock.calls[0][0]).toEqual({
      file,
      supplierId: 'v-uni',
      source: 'WEBSITE',
      mapping: { ...PREVIEW.suggestedMapping, barcode: 'Notes' },
    });
    expect(screen.getByTestId('listing-load-report-created')).toHaveTextContent('600');
    expect(screen.getByTestId('listing-load-report-updated')).toHaveTextContent('10');
    expect(screen.getByTestId('listing-load-report-unchanged')).toHaveTextContent('3');
    expect(screen.getByTestId('listing-load-report-skipped')).toHaveTextContent('3');
    expect(screen.getByTestId('listing-load-report-unmatched')).toHaveTextContent(
      '600 new listings are unmatched',
    );
    expect(screen.getByTestId('listing-load-report-units')).toHaveTextContent(
      '2 rows were loaded without a selling unit',
    );
    const skipped = screen.getByTestId('listing-load-skipped');
    expect(skipped).toHaveTextContent('No product code');
    expect(skipped).toHaveTextContent('Same code as an earlier row in this file');
    expect(screen.getByText('Showing the first 2 of 3 skipped rows.')).toBeInTheDocument();
  });

  it('will not load without the code and name columns', async () => {
    mockedPreview.mockResolvedValue({
      ...PREVIEW,
      suggestedMapping: { ...PREVIEW.suggestedMapping, productName: null },
    });
    renderPage();
    await chooseSupplierAndFile();
    fireEvent.click(screen.getByTestId('listing-load-read'));
    await screen.findByTestId('listing-load-step-mapping');

    fireEvent.click(screen.getByTestId('listing-load-run'));

    expect(screen.getByTestId('listing-load-error')).toHaveTextContent(
      'Choose the column that holds the product name',
    );
    expect(mockedRun).not.toHaveBeenCalled();
  });

  it("shows the server's reason when the file cannot be read", async () => {
    mockedPreview.mockRejectedValue(
      new apiClient.ApiRequestError({
        statusCode: 400,
        message: 'This file has no rows under its header',
      } as never),
    );
    renderPage();
    await chooseSupplierAndFile();
    fireEvent.click(screen.getByTestId('listing-load-read'));

    await waitFor(() =>
      expect(screen.getByTestId('listing-load-error')).toHaveTextContent(
        'This file has no rows under its header',
      ),
    );
    expect(screen.getByTestId('listing-load-step-file')).toBeInTheDocument();
  });

  it("lists each supplier's listings and unmatched count, and the recent loads", async () => {
    mockedOverview.mockResolvedValue({
      loads: [REPORT],
      suppliers: [{ supplier: { id: 'v-uni', name: 'Uniquip' }, listings: 613, unmatched: 600 }],
    });
    renderPage();

    expect(await screen.findByTestId('listing-load-unmatched-v-uni')).toHaveTextContent('600');
    const history = screen.getByTestId('listing-load-history');
    expect(history).toHaveTextContent('Uniquip');
    expect(history).toHaveTextContent('Website');
    expect(history).toHaveTextContent('uniquip.csv');
  });
});
