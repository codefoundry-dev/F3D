import * as apiClient from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import MaterialDetailPage from './MaterialDetailPage';

vi.mock('@forethread/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof apiClient>();
  return {
    ...actual,
    getMaterial: vi.fn(),
    getSupplierListings: vi.fn(),
    checkMaterialAttribute: vi.fn(),
    uncheckMaterialAttribute: vi.fn(),
  };
});

const permissionSet = { current: new Set<string>() };
vi.mock('@/shared/role', () => ({
  usePermissions: () => ({
    permissions: permissionSet.current,
    has: (k: string) => permissionSet.current.has(k),
    hasAll: (keys: string[]) => keys.every((k) => permissionSet.current.has(k)),
    hasAny: (keys: string[]) => keys.some((k) => permissionSet.current.has(k)),
  }),
}));

const mockedGetMaterial = apiClient.getMaterial as unknown as ReturnType<typeof vi.fn>;
const mockedGetSupplierListings = apiClient.getSupplierListings as unknown as ReturnType<
  typeof vi.fn
>;

function detail(over: Partial<apiClient.MaterialDetailDto> = {}): apiClient.MaterialDetailDto {
  return {
    id: 'mat-1',
    name: 'Colorbond Roofing Sheet 0.42mm',
    categoryId: 'c-1',
    categoryName: 'Roofing',
    uom: 'sheet',
    upc: 'CB-ROOF-0.42-SURF',
    manufacturer: 'Manufacturer / Brand',
    description: 'Colorbond steel roofing sheet, 0.42mm BMT.',
    sku: 'MAT-2025-0007',
    brand: 'Brand',
    manufacturerPartNumber: '1234567',
    subCategory: null,
    imageUrl: null,
    materialType: 'Roofing',
    itemType: 'Item type',
    countryOfOrigin: 'Australia',
    manufacturerSeriesModel: 'CEM-001',
    gradeClass: 'C24',
    standardNorm: null,
    colourFinish: 'Colour name',
    size: '123×456×123',
    pricePerUnit: '42.50',
    currency: 'AUD',
    costCode: null,
    taxCode: null,
    dimensions: {
      length: { value: 123456, uom: null },
      width: { value: 123456, uom: null },
      packaging: {
        unitsPerPackage: 12345678,
        packagingUnit: 'Packaging unit',
        weightPerPackage: 12345678,
      },
    },
    properties: { compressiveStrength: 12345678, fireRating: '1234' },
    status: 'PUBLIC',
    createdAt: '2025-01-20T00:00:00.000Z',
    updatedAt: '2025-01-20T00:00:00.000Z',
    createdBy: { id: 'u-1', name: 'Sarah Chen' },
    ...over,
  };
}

function renderDetail() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/material-catalogue/mat-1']}>
        <Routes>
          <Route path="/material-catalogue/:id" element={<MaterialDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('MaterialDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissionSet.current = new Set();
  });

  it('renders core identification and additional properties', async () => {
    mockedGetMaterial.mockResolvedValue(detail());

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Colorbond Roofing Sheet 0.42mm', level: 1 }),
    ).toBeInTheDocument();
    // Internal id (sku) shows under the title and as a field.
    expect(screen.getAllByText('MAT-2025-0007').length).toBeGreaterThan(0);
    // Core fields (Roofing appears as both category and material type).
    expect(screen.getAllByText('Roofing').length).toBeGreaterThan(0);
    expect(screen.getByText('Australia')).toBeInTheDocument();
    expect(screen.getByText('CB-ROOF-0.42-SURF')).toBeInTheDocument();
    // Additional properties — humanized property key.
    expect(screen.getByText('Fire rating')).toBeInTheDocument();
    expect(screen.getByText('Compressive strength')).toBeInTheDocument();
  });

  it('hides the Edit buttons without material.update', async () => {
    mockedGetMaterial.mockResolvedValue(detail());

    renderDetail();
    await screen.findByRole('heading', { name: 'Colorbond Roofing Sheet 0.42mm', level: 1 });

    expect(screen.queryByTestId('material-detail-edit')).not.toBeInTheDocument();
  });

  it('shows Edit when material.update is granted', async () => {
    permissionSet.current = new Set(['material.update']);
    mockedGetMaterial.mockResolvedValue(detail());

    renderDetail();
    await screen.findByRole('heading', { name: 'Colorbond Roofing Sheet 0.42mm', level: 1 });

    expect(screen.getAllByTestId('material-detail-edit').length).toBeGreaterThan(0);
  });

  it('renders a not-found state on error', async () => {
    mockedGetMaterial.mockRejectedValue(new Error('boom'));

    renderDetail();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  describe('supplier listings (FOR-410)', () => {
    beforeEach(() => mockedGetSupplierListings.mockResolvedValue([]));

    it('shows on a Master Catalogue item to a user who may list them', async () => {
      permissionSet.current = new Set(['material.listSupplierListings']);
      mockedGetMaterial.mockResolvedValue(detail({ companyId: null }));

      renderDetail();

      expect(await screen.findByTestId('supplier-listings')).toBeInTheDocument();
      expect(mockedGetSupplierListings).toHaveBeenCalledWith('mat-1');
      // Listing without the manage permission is read-only.
      expect(screen.queryByTestId('supplier-listing-add')).not.toBeInTheDocument();
    });

    it('is hidden without the permission', async () => {
      mockedGetMaterial.mockResolvedValue(detail({ companyId: null }));

      renderDetail();
      await screen.findByRole('heading', { name: 'Colorbond Roofing Sheet 0.42mm', level: 1 });

      expect(screen.queryByTestId('supplier-listings')).not.toBeInTheDocument();
      expect(mockedGetSupplierListings).not.toHaveBeenCalled();
    });

    it("is hidden on a company's private material", async () => {
      permissionSet.current = new Set([
        'material.listSupplierListings',
        'material.manageSupplierListings',
      ]);
      mockedGetMaterial.mockResolvedValue(detail({ companyId: 'c-1', status: 'PRIVATE' }));

      renderDetail();
      await screen.findByRole('heading', { name: 'Colorbond Roofing Sheet 0.42mm', level: 1 });

      expect(screen.queryByTestId('supplier-listings')).not.toBeInTheDocument();
      expect(mockedGetSupplierListings).not.toHaveBeenCalled();
    });
  });

  describe('attributes of the type', () => {
    const attributes: apiClient.MaterialAttributeDto[] = [
      { name: 'Conductor size', level: 'MUST', value: '2.5 mm²', checkedAt: null },
      { name: 'Core colour', level: 'MUST', value: null, checkedAt: null },
      { name: 'Insulation material', level: 'COMPARE', value: null, checkedAt: null },
      { name: 'Stranding', level: 'COMPARE', value: '7/0.67', checkedAt: null },
      { name: 'Standards', level: 'INFO', value: null, checkedAt: null },
    ];

    it('lists every key attribute and the others that have a value', async () => {
      mockedGetMaterial.mockResolvedValue(
        detail({ materialType: null, subCategory: 'Building Wire', attributes }),
      );

      renderDetail();

      const must = within(await screen.findByTestId('material-attributes-must'));
      expect(must.getByText('2.5 mm²')).toBeInTheDocument();
      expect(must.getByText('Core colour')).toBeInTheDocument();
      expect(must.getByText('Not recorded')).toBeInTheDocument();
      expect(screen.getByText('7/0.67')).toBeInTheDocument();
      expect(screen.queryByText('Insulation material')).not.toBeInTheDocument();
      expect(screen.queryByTestId('material-attributes-info')).not.toBeInTheDocument();
      // The type itself is shown as the material type.
      expect(screen.getByText('Building Wire')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('material-attributes-toggle'));
      expect(screen.getByText('Insulation material')).toBeInTheDocument();
      expect(screen.getByText('Standards')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('material-attributes-toggle'));
      expect(screen.queryByText('Standards')).not.toBeInTheDocument();
    });

    describe('checking a value (FOR-429)', () => {
      const CHECKED_AT = '2026-12-16T10:00:00.000Z';
      const check = vi.mocked(apiClient.checkMaterialAttribute);
      const uncheck = vi.mocked(apiClient.uncheckMaterialAttribute);
      const withFirst = (value: string | null, checkedAt: string | null) => [
        { ...attributes[0], value, checkedAt },
        ...attributes.slice(1),
      ];
      const open = async () =>
        fireEvent.click(await screen.findByRole('button', { name: 'Check Conductor size' }));

      beforeEach(() => {
        check.mockReset();
        uncheck.mockReset();
        permissionSet.current = new Set(['material.read', 'material.manageAttributes']);
        mockedGetMaterial.mockResolvedValue(detail({ subCategory: 'Building Wire', attributes }));
      });

      it('is offered only to people who may, and only on Master Catalogue items', async () => {
        permissionSet.current = new Set(['material.read']);
        const { unmount } = renderDetail();
        await screen.findByTestId('material-attributes');
        expect(screen.queryByRole('button', { name: /^Check / })).not.toBeInTheDocument();
        unmount();

        permissionSet.current = new Set(['material.read', 'material.manageAttributes']);
        mockedGetMaterial.mockResolvedValue(
          detail({ companyId: 'c-1', subCategory: 'Building Wire', attributes }),
        );
        renderDetail();
        await screen.findByTestId('material-attributes');
        expect(screen.queryByRole('button', { name: /^Check / })).not.toBeInTheDocument();
      });

      it('saves the corrected value and shows it as checked', async () => {
        check.mockResolvedValue(withFirst('4 mm²', CHECKED_AT));
        renderDetail();
        await open();

        const input = screen.getByTestId('check-attribute-value');
        expect(input).toHaveValue('2.5 mm²');
        expect(screen.queryByTestId('check-attribute-undo')).not.toBeInTheDocument();
        fireEvent.change(input, { target: { value: ' 4 mm² ' } });
        fireEvent.click(screen.getByTestId('check-attribute-save'));

        expect(await screen.findByText('4 mm²')).toBeInTheDocument();
        expect(screen.getByText('Checked')).toBeInTheDocument();
        expect(screen.queryByTestId('check-attribute-form')).not.toBeInTheDocument();
        expect(check.mock.calls[0].slice(0, 2)).toEqual([
          'mat-1',
          { name: 'Conductor size', value: '4 mm²' },
        ]);
      });

      it('saves an empty value as not known', async () => {
        check.mockResolvedValue(withFirst(null, CHECKED_AT));
        renderDetail();
        await open();

        fireEvent.change(screen.getByTestId('check-attribute-value'), { target: { value: '' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save as not known' }));

        expect(await screen.findByText('Not known')).toBeInTheDocument();
        expect(check.mock.calls[0][1]).toEqual({ name: 'Conductor size', value: null });
      });

      it('goes back to the value read from the text', async () => {
        mockedGetMaterial.mockResolvedValue(
          detail({ subCategory: 'Building Wire', attributes: withFirst('4 mm²', CHECKED_AT) }),
        );
        uncheck.mockResolvedValue(attributes);
        renderDetail();
        await open();
        fireEvent.click(screen.getByTestId('check-attribute-undo'));

        expect(await screen.findByText('2.5 mm²')).toBeInTheDocument();
        expect(screen.queryByText('Checked')).not.toBeInTheDocument();
        expect(uncheck.mock.calls[0].slice(0, 2)).toEqual(['mat-1', 'Conductor size']);
      });

      it('keeps the form open and says so when saving fails', async () => {
        check.mockRejectedValue(new Error('offline'));
        renderDetail();
        await open();
        fireEvent.click(screen.getByTestId('check-attribute-save'));

        await waitFor(() =>
          expect(screen.getByRole('alert')).toHaveTextContent('The value could not be saved'),
        );
        expect(screen.getByTestId('check-attribute-form')).toBeInTheDocument();
      });
    });

    it('is left out when the type has no attribute list', async () => {
      mockedGetMaterial.mockResolvedValue(detail({ subCategory: 'Other', attributes: [] }));

      renderDetail();
      await screen.findByRole('heading', { name: 'Colorbond Roofing Sheet 0.42mm', level: 1 });

      expect(screen.queryByTestId('material-attributes')).not.toBeInTheDocument();
    });
  });

  it('shows the Internal ID, not the supplier code, in the Internal ID field (FOR-408)', async () => {
    mockedGetMaterial.mockResolvedValue(detail({ internalId: 'FT-000123' }));

    renderDetail();

    expect(await screen.findByText('FT-000123')).toBeInTheDocument();
  });

  it("labels a private material's code as its Company Code (FOR-409)", async () => {
    mockedGetMaterial.mockResolvedValue(detail({ companyId: 'comp-1', sku: 'MAT-000007' }));

    renderDetail();

    expect(await screen.findByText('Company code')).toBeInTheDocument();
    expect(screen.queryByText('Material code')).not.toBeInTheDocument();
  });

  it('keeps the Material code label for a Master Catalogue item', async () => {
    mockedGetMaterial.mockResolvedValue(detail({ companyId: null, sku: 'SUP-1' }));

    renderDetail();

    expect(await screen.findByText('Material code')).toBeInTheDocument();
    expect(screen.queryByText('Company code')).not.toBeInTheDocument();
  });

  describe('Base Unit (FOR-411)', () => {
    it("shows a Master Catalogue item's unit as its Base Unit, by name", async () => {
      mockedGetMaterial.mockResolvedValue(detail({ companyId: null, uom: 'm' }));

      renderDetail();

      expect(await screen.findByText('Base Unit')).toBeInTheDocument();
      expect(screen.getByTestId('material-detail-base-unit')).toHaveTextContent('Metre (m)');
      expect(screen.queryByTestId('material-detail-unit-not-in-list')).not.toBeInTheDocument();
      expect(screen.queryByText('Unit of Measure')).not.toBeInTheDocument();
    });

    it('keeps and flags a unit that is not in the unit list', async () => {
      mockedGetMaterial.mockResolvedValue(detail({ companyId: null, uom: '4ft' }));

      renderDetail();

      expect(await screen.findByTestId('material-detail-base-unit')).toHaveTextContent('4ft');
      expect(screen.getByTestId('material-detail-unit-not-in-list')).toHaveTextContent(
        'Not in the unit list',
      );
    });

    it("leaves a private material's unit as a plain Unit of Measure", async () => {
      mockedGetMaterial.mockResolvedValue(
        detail({ companyId: 'comp-1', status: 'PRIVATE', uom: '4ft' }),
      );

      renderDetail();

      expect(await screen.findByText('Unit of Measure')).toBeInTheDocument();
      expect(screen.queryByText('Base Unit')).not.toBeInTheDocument();
      expect(screen.queryByTestId('material-detail-unit-not-in-list')).not.toBeInTheDocument();
    });
  });
});
