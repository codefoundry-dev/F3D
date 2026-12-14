import * as apiClient from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ImportSuppliersPage from './ImportSuppliersPage';

vi.mock('@forethread/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof apiClient>();
  return {
    ...actual,
    previewVendorImport: vi.fn(),
    reviewVendorImport: vi.fn(),
    runVendorImport: vi.fn(),
  };
});

const permissionSet = { current: new Set<string>() };
vi.mock('@/shared/role', () => ({
  usePermissions: () => ({ has: (k: string) => permissionSet.current.has(k) }),
}));

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const mockedPreview = mocked(apiClient.previewVendorImport);
const mockedReview = mocked(apiClient.reviewVendorImport);
const mockedRun = mocked(apiClient.runVendorImport);

const MAPPING: apiClient.VendorImportMapping = {
  vendorName: 'Supplier',
  vendorEmail: null,
  vendorPhone: null,
  vendorAddress: null,
  branchName: 'Branch',
  branchCode: 'Code',
  branchAddress: 'Address',
  branchRegion: null,
  contactName: 'Contact',
  contactEmail: 'Email',
  contactPhone: null,
  contactPosition: null,
};

const PREVIEW: apiClient.VendorImportPreviewDto = {
  fileName: 'suppliers.csv',
  headers: ['Supplier', 'Branch', 'Code', 'Address', 'Contact', 'Email', 'Notes'],
  sampleRows: [['CNW', 'Brisbane', 'BNE', '1 Main St', 'Dana Lee', 'dana@cnw.test', 'x']],
  rowCount: 3,
  suggestedMapping: MAPPING,
  suggestedBy: 'AI',
};

const REVIEW: apiClient.VendorImportReviewDto = {
  saved: false,
  fileName: 'suppliers.csv',
  rowCount: 3,
  counts: {
    vendorsCreated: 1,
    vendorsAdded: 0,
    vendorsExisting: 1,
    branchesCreated: 1,
    branchesExisting: 1,
    contactsCreated: 1,
    contactsExisting: 0,
    rowsImported: 2,
    rowsSkipped: 1,
  },
  vendors: [
    {
      action: 'CREATE',
      vendorId: null,
      name: 'CNW',
      email: null,
      phone: null,
      branches: [
        {
          action: 'CREATE',
          name: 'Brisbane',
          code: 'BNE',
          address: '1 Main St',
          region: null,
          rows: [2],
        },
      ],
      contacts: [
        {
          action: 'CREATE',
          name: 'Dana Lee',
          email: 'dana@cnw.test',
          phone: null,
          position: null,
          branchCodes: ['BNE'],
          rows: [2],
        },
      ],
      rows: [2],
    },
    {
      action: 'EXISTING',
      vendorId: 'v-rexel',
      name: 'Rexel',
      email: 'sales@rexel.test',
      phone: null,
      branches: [
        {
          action: 'EXISTING',
          name: 'Sydney',
          code: 'SYD',
          address: '2 High St',
          region: null,
          rows: [3],
        },
      ],
      contacts: [],
      rows: [3],
    },
  ],
  skippedRows: [{ row: 4, vendorName: null, reasons: ['NO_VENDOR_NAME', 'CONTACT_INCOMPLETE'] }],
};

const file = new File(['Supplier,Branch\nCNW,Brisbane'], 'suppliers.csv', { type: 'text/csv' });

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ImportSuppliersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function toMapping() {
  fireEvent.change(screen.getByTestId('vendor-import-file'), { target: { files: [file] } });
  fireEvent.click(screen.getByTestId('vendor-import-read'));
  await screen.findByTestId('vendor-import-step-mapping');
}

async function toReview() {
  await toMapping();
  fireEvent.click(screen.getByTestId('vendor-import-review'));
  await screen.findByTestId('vendor-import-step-review');
}

describe('ImportSuppliersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissionSet.current = new Set(['vendor.import']);
    mockedPreview.mockResolvedValue(PREVIEW);
    mockedReview.mockResolvedValue(REVIEW);
    mockedRun.mockResolvedValue({ ...REVIEW, saved: true });
  });

  it('is closed to a user without the permission', () => {
    permissionSet.current = new Set();
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent(/do not have permission/i);
    expect(screen.queryByTestId('vendor-import-file')).not.toBeInTheDocument();
  });

  it('asks for a file before reading', () => {
    renderPage();
    fireEvent.click(screen.getByTestId('vendor-import-read'));
    expect(screen.getByTestId('vendor-import-error')).toHaveTextContent('Choose a file to import.');
    expect(mockedPreview).not.toHaveBeenCalled();
  });

  it('shows the suggested columns, says who suggested them, and lets the user change one', async () => {
    renderPage();
    await toMapping();

    expect(screen.getByTestId('vendor-import-mapping-intro')).toHaveTextContent(
      'suppliers.csv has 3 rows',
    );
    expect(screen.getByTestId('vendor-import-suggested-by')).toHaveTextContent(/suggested by AI/);
    expect(
      within(screen.getByTestId('vendor-import-map-vendorName')).getByRole('button'),
    ).toHaveTextContent('Supplier');
    expect(screen.getByTestId('vendor-import-sample')).toHaveTextContent('dana@cnw.test');

    // Change the contact email column to "Notes".
    fireEvent.click(
      within(screen.getByTestId('vendor-import-map-contactEmail')).getByRole('button'),
    );
    fireEvent.click(await screen.findByRole('option', { name: 'Notes' }));
    fireEvent.click(screen.getByTestId('vendor-import-review'));

    await waitFor(() => expect(mockedReview).toHaveBeenCalled());
    expect(mockedReview.mock.calls[0][0]).toEqual({
      file,
      mapping: { ...MAPPING, contactEmail: 'Notes' },
    });
  });

  it('says so when the columns were matched on their names only', async () => {
    mockedPreview.mockResolvedValue({ ...PREVIEW, suggestedBy: 'HEADERS' });
    renderPage();
    await toMapping();
    expect(screen.getByTestId('vendor-import-suggested-by')).toHaveTextContent(
      'suggested from the column names',
    );
  });

  it('will not review without a supplier name column', async () => {
    mockedPreview.mockResolvedValue({
      ...PREVIEW,
      suggestedMapping: { ...MAPPING, vendorName: null },
    });
    renderPage();
    await toMapping();
    fireEvent.click(screen.getByTestId('vendor-import-review'));
    expect(screen.getByTestId('vendor-import-error')).toHaveTextContent(
      'Choose the column that holds the supplier name.',
    );
    expect(mockedReview).not.toHaveBeenCalled();
  });

  it('reviews what will be created and what is skipped, and saves nothing yet', async () => {
    renderPage();
    await toReview();

    expect(screen.getByTestId('vendor-import-no-emails')).toHaveTextContent(
      'Nothing has been saved yet. No emails or invitations will be sent.',
    );
    expect(screen.getByTestId('vendor-import-count-vendorsCreated')).toHaveTextContent('1');
    expect(screen.getByTestId('vendor-import-count-rowsSkipped')).toHaveTextContent('1');

    const [cnw, rexel] = screen.getAllByTestId('vendor-import-vendor');
    expect(cnw).toHaveTextContent('CNW');
    expect(cnw).toHaveTextContent('New vendor');
    expect(cnw).toHaveTextContent('Brisbane (BNE), 1 Main St');
    expect(cnw).toHaveTextContent('Dana Lee, dana@cnw.test at BNE');
    expect(rexel).toHaveTextContent('Already your vendor: not changed');
    expect(rexel).toHaveTextContent('Sydney (SYD), 2 High St');
    expect(rexel).toHaveTextContent('Already there: not changed');

    const skipped = screen.getByTestId('vendor-import-skipped');
    expect(within(skipped).getByText('4')).toBeInTheDocument();
    expect(skipped).toHaveTextContent('No supplier name. A contact needs a name and an email');
    expect(mockedRun).not.toHaveBeenCalled();
  });

  it('imports on confirm and shows the result', async () => {
    renderPage();
    await toReview();
    fireEvent.click(screen.getByTestId('vendor-import-confirm'));

    await screen.findByTestId('vendor-import-step-done');
    expect(mockedRun.mock.calls[0][0]).toEqual({ file, mapping: MAPPING });
    expect(screen.getByTestId('vendor-import-no-emails')).toHaveTextContent(
      'No emails or invitations were sent.',
    );
    expect(screen.getByTestId('vendor-import-view-vendors')).toBeInTheDocument();
  });

  it('goes back to the columns from the review without importing', async () => {
    renderPage();
    await toReview();
    fireEvent.click(screen.getByTestId('vendor-import-back-to-mapping'));
    expect(screen.getByTestId('vendor-import-step-mapping')).toBeInTheDocument();
    expect(mockedRun).not.toHaveBeenCalled();
  });

  it('has nothing to confirm when the file adds nothing new', async () => {
    mockedReview.mockResolvedValue({
      ...REVIEW,
      counts: { ...REVIEW.counts, vendorsCreated: 0, branchesCreated: 0, contactsCreated: 0 },
      vendors: [REVIEW.vendors[1]],
    });
    renderPage();
    await toReview();
    expect(screen.getByTestId('vendor-import-nothing')).toBeInTheDocument();
    expect(screen.getByTestId('vendor-import-confirm')).toBeDisabled();
  });

  it('shows the server’s reason when the import fails, and stays on the review', async () => {
    mockedRun.mockRejectedValue(
      new apiClient.ApiRequestError({
        statusCode: 409,
        message: 'Your vendors changed while the import was being saved.',
      } as never),
    );
    renderPage();
    await toReview();
    fireEvent.click(screen.getByTestId('vendor-import-confirm'));
    expect(await screen.findByTestId('vendor-import-error')).toHaveTextContent(
      'Your vendors changed while the import was being saved.',
    );
    expect(screen.getByTestId('vendor-import-step-review')).toBeInTheDocument();
  });
});
