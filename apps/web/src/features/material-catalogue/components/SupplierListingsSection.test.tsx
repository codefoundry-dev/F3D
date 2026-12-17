import * as apiClient from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SupplierListingsSection } from './SupplierListingsSection';

vi.mock('@forethread/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof apiClient>();
  return {
    ...actual,
    getSupplierListings: vi.fn(),
    createSupplierListing: vi.fn(),
    updateSupplierListing: vi.fn(),
    deleteSupplierListing: vi.fn(),
    getCompanies: vi.fn(),
  };
});

vi.mock('@forethread/ui-components', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@forethread/ui-components')>();
  return { ...actual, toast: { success: vi.fn(), error: vi.fn() } };
});

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const mockedList = mocked(apiClient.getSupplierListings);
const mockedCreate = mocked(apiClient.createSupplierListing);
const mockedUpdate = mocked(apiClient.updateSupplierListing);
const mockedDelete = mocked(apiClient.deleteSupplierListing);
const mockedCompanies = mocked(apiClient.getCompanies);

function listing(over: Partial<apiClient.SupplierListingDto> = {}): apiClient.SupplierListingDto {
  return {
    id: 'sl-1',
    materialId: 'mat-1',
    supplier: { id: 'v-tle', name: 'TLE Electrical' },
    supplierCode: 'TLE-2.5TPS',
    productName: '2.5mm TPS cable 100M DRUM',
    manufacturer: null,
    manufacturerPartNumber: null,
    barcode: null,
    imageUrl: null,
    sellingUnit: 'drum',
    packQuantity: null,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    ...over,
  };
}

const VENDORS = {
  items: [
    { id: 'v-tle', legalName: 'TLE Electrical' },
    { id: 'v-mmem', legalName: 'Middy’s' },
  ],
  meta: { page: 1, limit: 50, total: 2, totalPages: 1 },
};

function conflict(message: string) {
  const headers = new AxiosHeaders();
  return new AxiosError('Conflict', '409', { headers }, null, {
    status: 409,
    statusText: 'Conflict',
    headers,
    config: { headers },
    data: { message },
  });
}

/** Pick a unit in the modal's selling-unit dropdown by its label. */
async function chooseSellingUnit(label: string) {
  fireEvent.click(within(screen.getByTestId('supplier-listing-unit')).getByRole('button'));
  fireEvent.click(await screen.findByRole('option', { name: label }));
}

function renderSection(props: Partial<Parameters<typeof SupplierListingsSection>[0]> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SupplierListingsSection
        materialId="mat-1"
        itemName="TPS cable 2.5mm"
        legacyCode={null}
        baseUnit="m"
        canManage
        {...props}
      />
    </QueryClientProvider>,
  );
}

describe('SupplierListingsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedList.mockResolvedValue([listing()]);
    mockedCompanies.mockResolvedValue(VENDORS);
  });

  it("lists each supplier's code, name and selling unit", async () => {
    renderSection();

    const row = await screen.findByTestId('supplier-listing-row-sl-1');
    expect(row).toHaveTextContent('TLE Electrical');
    expect(row).toHaveTextContent('TLE-2.5TPS');
    expect(row).toHaveTextContent('2.5mm TPS cable 100M DRUM');
    expect(row).toHaveTextContent('Drum');
    expect(mockedList).toHaveBeenCalledWith('mat-1');
  });

  it('shows the price basis in the Base Unit when the Pack Quantity is known', async () => {
    mockedList.mockResolvedValue([
      listing({ packQuantity: 100 }),
      listing({ id: 'sl-2', supplier: { id: 'v-mmem', name: 'Middy’s' }, sellingUnit: 'm' }),
    ]);
    renderSection();

    expect(await screen.findByTestId('supplier-listing-basis-sl-1')).toHaveTextContent(
      'Per drum of 100 m',
    );
    // Sold in the Base Unit itself: nothing to convert.
    expect(screen.getByTestId('supplier-listing-basis-sl-2')).toHaveTextContent('Per m');
  });

  it('says the conversion is not known for a listing with no Pack Quantity', async () => {
    renderSection();

    expect(await screen.findByTestId('supplier-listing-basis-sl-1')).toHaveTextContent(
      'Conversion not known',
    );
  });

  it("does not convert while the item's own unit is not in the unit list", async () => {
    mockedList.mockResolvedValue([listing({ packQuantity: 100 })]);
    renderSection({ baseUnit: '4ft' });

    expect(await screen.findByTestId('supplier-listing-basis-sl-1')).toHaveTextContent(
      'Conversion not known',
    );
    fireEvent.click(screen.getByTestId('supplier-listing-edit-sl-1'));
    expect(screen.getByTestId('supplier-listing-pack-quantity')).toBeDisabled();
    expect(screen.getByTestId('supplier-listing-pack-quantity-hint')).toHaveTextContent(
      'Give the item a Base Unit',
    );
  });

  it('says so when the item has no listings', async () => {
    mockedList.mockResolvedValue([]);
    renderSection();

    expect(await screen.findByTestId('supplier-listings-empty')).toBeInTheDocument();
  });

  it('offers no add, edit or remove without the manage permission', async () => {
    renderSection({ canManage: false });
    await screen.findByTestId('supplier-listing-row-sl-1');

    expect(screen.queryByTestId('supplier-listing-add')).not.toBeInTheDocument();
    expect(screen.queryByTestId('supplier-listing-edit-sl-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('supplier-listing-remove-sl-1')).not.toBeInTheDocument();
  });

  it('adds a listing for a supplier that has none yet', async () => {
    mockedCreate.mockResolvedValue(
      listing({ id: 'sl-2', supplier: { id: 'v-mmem', name: 'Middy’s' }, supplierCode: 'M-778' }),
    );
    renderSection();
    await screen.findByTestId('supplier-listing-row-sl-1');

    fireEvent.click(screen.getByTestId('supplier-listing-add'));
    const picker = screen.getByTestId('supplier-listing-supplier');
    fireEvent.click(within(picker).getByRole('button'));
    // TLE already has a listing on this item, so only the other supplier is offered.
    const option = await screen.findByRole('option', { name: 'Middy’s' });
    expect(screen.queryByRole('option', { name: 'TLE Electrical' })).not.toBeInTheDocument();
    fireEvent.click(option);

    fireEvent.change(screen.getByTestId('supplier-listing-code'), { target: { value: ' M-778 ' } });
    // No unit yet, so there is nothing for a Pack Quantity to count.
    expect(screen.getByTestId('supplier-listing-pack-quantity')).toBeDisabled();
    await chooseSellingUnit('Box');
    expect(screen.getByTestId('supplier-listing-pack-quantity-hint')).toHaveTextContent(
      'How many m one box holds',
    );
    fireEvent.change(screen.getByTestId('supplier-listing-pack-quantity'), {
      target: { value: '250' },
    });
    fireEvent.click(screen.getByTestId('supplier-listing-submit'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    expect(mockedCreate.mock.calls[0].slice(0, 2)).toEqual([
      'mat-1',
      {
        supplierId: 'v-mmem',
        supplierCode: 'M-778',
        productName: '',
        sellingUnit: 'box',
        packQuantity: 250,
      },
    ]);
    await waitFor(() =>
      expect(screen.queryByTestId('supplier-listing-form')).not.toBeInTheDocument(),
    );
  });

  it('asks for a supplier and a code before saving', async () => {
    renderSection();
    await screen.findByTestId('supplier-listing-row-sl-1');

    fireEvent.click(screen.getByTestId('supplier-listing-add'));
    fireEvent.click(screen.getByTestId('supplier-listing-submit'));

    expect(screen.getByText('Select a supplier')).toBeInTheDocument();
    expect(screen.getByText("Enter the supplier's product code")).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("starts a new listing from the item's own code until a listing carries it", async () => {
    mockedList.mockResolvedValue([]);
    const first = renderSection({ legacyCode: 'TLE-2.5TPS' });
    await screen.findByTestId('supplier-listings-empty');
    fireEvent.click(screen.getByTestId('supplier-listing-add'));
    expect(screen.getByTestId('supplier-listing-code')).toHaveValue('TLE-2.5TPS');
    first.unmount();

    mockedList.mockResolvedValue([listing()]);
    renderSection({ legacyCode: 'TLE-2.5TPS' });
    await screen.findByTestId('supplier-listing-row-sl-1');
    fireEvent.click(screen.getByTestId('supplier-listing-add'));
    expect(screen.getByTestId('supplier-listing-code')).toHaveValue('');
  });

  it('edits a listing without offering a different supplier', async () => {
    mockedUpdate.mockResolvedValue(listing({ sellingUnit: 'roll' }));
    renderSection();
    await screen.findByTestId('supplier-listing-row-sl-1');

    fireEvent.click(screen.getByTestId('supplier-listing-edit-sl-1'));
    expect(screen.getByTestId('supplier-listing-supplier')).toHaveTextContent('TLE Electrical');
    expect(
      within(screen.getByTestId('supplier-listing-supplier')).queryByRole('button'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('supplier-listing-code')).toHaveValue('TLE-2.5TPS');

    await chooseSellingUnit('Roll');
    fireEvent.click(screen.getByTestId('supplier-listing-submit'));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled());
    expect(mockedUpdate.mock.calls[0].slice(0, 3)).toEqual([
      'mat-1',
      'sl-1',
      {
        supplierCode: 'TLE-2.5TPS',
        productName: '2.5mm TPS cable 100M DRUM',
        sellingUnit: 'roll',
        packQuantity: null,
      },
    ]);
  });

  it('refuses a Pack Quantity that is not more than zero', async () => {
    renderSection();
    await screen.findByTestId('supplier-listing-row-sl-1');

    fireEvent.click(screen.getByTestId('supplier-listing-edit-sl-1'));
    fireEvent.change(screen.getByTestId('supplier-listing-pack-quantity'), {
      target: { value: '0' },
    });
    fireEvent.click(screen.getByTestId('supplier-listing-submit'));

    expect(screen.getByText('Enter a number greater than zero')).toBeInTheDocument();
    expect(mockedUpdate).not.toHaveBeenCalled();
  });

  it('sends no Pack Quantity for a listing that sells in the Base Unit', async () => {
    mockedList.mockResolvedValue([listing({ packQuantity: 100 })]);
    mockedUpdate.mockResolvedValue(listing({ sellingUnit: 'm' }));
    renderSection();
    await screen.findByTestId('supplier-listing-row-sl-1');

    fireEvent.click(screen.getByTestId('supplier-listing-edit-sl-1'));
    expect(screen.getByTestId('supplier-listing-pack-quantity')).toHaveValue('100');
    await chooseSellingUnit('Metre (m)');
    expect(screen.getByTestId('supplier-listing-pack-quantity')).toBeDisabled();
    fireEvent.click(screen.getByTestId('supplier-listing-submit'));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalled());
    expect(mockedUpdate.mock.calls[0][2]).toMatchObject({ sellingUnit: 'm', packQuantity: null });
  });

  it('shows why a save was refused and keeps the form open', async () => {
    mockedUpdate.mockRejectedValue(
      conflict('This supplier already uses this code for FT-000042 Other cable'),
    );
    renderSection();
    await screen.findByTestId('supplier-listing-row-sl-1');

    fireEvent.click(screen.getByTestId('supplier-listing-edit-sl-1'));
    fireEvent.change(screen.getByTestId('supplier-listing-code'), { target: { value: 'TAKEN' } });
    fireEvent.click(screen.getByTestId('supplier-listing-submit'));

    expect(await screen.findByTestId('supplier-listing-error')).toHaveTextContent(
      'This supplier already uses this code for FT-000042 Other cable',
    );
    expect(screen.getByTestId('supplier-listing-form')).toBeInTheDocument();
  });

  it('shows the reason as the shared API client reports it', async () => {
    mockedUpdate.mockRejectedValue(
      new apiClient.ApiRequestError({
        message: 'This supplier already uses this code for FT-000042 Other cable',
        statusCode: 409,
      }),
    );
    renderSection();
    await screen.findByTestId('supplier-listing-row-sl-1');

    fireEvent.click(screen.getByTestId('supplier-listing-edit-sl-1'));
    fireEvent.change(screen.getByTestId('supplier-listing-code'), { target: { value: 'TAKEN' } });
    fireEvent.click(screen.getByTestId('supplier-listing-submit'));

    expect(await screen.findByTestId('supplier-listing-error')).toHaveTextContent(
      'This supplier already uses this code for FT-000042 Other cable',
    );
  });

  it('removes a listing after confirmation', async () => {
    mockedDelete.mockResolvedValue({ success: true });
    renderSection();
    await screen.findByTestId('supplier-listing-row-sl-1');

    fireEvent.click(screen.getByTestId('supplier-listing-remove-sl-1'));
    expect(mockedDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove listing' }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalled());
    expect(mockedDelete.mock.calls[0].slice(0, 2)).toEqual(['mat-1', 'sl-1']);
  });
});
