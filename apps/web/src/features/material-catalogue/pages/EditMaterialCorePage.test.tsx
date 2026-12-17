import * as apiClient from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import EditMaterialCorePage from './EditMaterialCorePage';

vi.mock('@forethread/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof apiClient>();
  return {
    ...actual,
    getMaterial: vi.fn(),
    updateMaterial: vi.fn(),
    getMaterialCategories: vi.fn(),
    getMaterialFacets: vi.fn(),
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

const mockedFacets = apiClient.getMaterialFacets as unknown as ReturnType<typeof vi.fn>;
const FACETS = {
  manufacturers: [],
  uoms: [],
  materialTypes: ['Roofing'],
  materialTypesByCategory: { 'cat-roofing': ['Roofing'] },
  countriesOfOrigin: [],
  unitsToFix: 0,
};
const mockedGet = apiClient.getMaterial as unknown as ReturnType<typeof vi.fn>;
const mockedUpdate = apiClient.updateMaterial as unknown as ReturnType<typeof vi.fn>;
const mockedCategories = apiClient.getMaterialCategories as unknown as ReturnType<typeof vi.fn>;

const CATEGORIES = [{ id: 'cat-roofing', name: 'Roofing', isActive: true, materialCount: 0 }];

function material(over: Partial<apiClient.MaterialDetailDto> = {}): apiClient.MaterialDetailDto {
  return {
    id: 'mat-1',
    name: 'Colorbond Roofing Sheet',
    categoryId: 'cat-roofing',
    categoryName: 'Roofing',
    uom: 'sheet',
    upc: 'UPC-1',
    manufacturer: 'BuildTech',
    description: 'A roofing sheet.',
    sku: 'ROOF-007',
    brand: null,
    manufacturerPartNumber: 'MPN-1',
    subCategory: null,
    imageUrl: null,
    materialType: 'Roofing',
    itemType: null,
    countryOfOrigin: 'Australia',
    manufacturerSeriesModel: 'CEM-001',
    gradeClass: 'C24',
    standardNorm: 'EN',
    colourFinish: null,
    size: '123×456',
    pricePerUnit: '42.50',
    currency: 'AUD',
    costCode: null,
    taxCode: null,
    dimensions: { length: { value: 1200, uom: 'mm' } },
    properties: { fireRating: 'A1' },
    status: 'PUBLIC',
    createdAt: '2025-01-20T00:00:00.000Z',
    updatedAt: '2025-01-20T00:00:00.000Z',
    createdBy: null,
    ...over,
  };
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/material-catalogue/mat-1/edit']}>
        <Routes>
          <Route path="/material-catalogue/:id/edit" element={<EditMaterialCorePage />} />
          <Route path="/material-catalogue/:id" element={<div data-testid="detail-page" />} />
          <Route path="/material-catalogue" element={<div data-testid="catalogue-page" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('EditMaterialCorePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: an approver (SA) — a direct edit that navigates to the detail page.
    permissionSet.current = new Set(['material.approve']);
    mockedCategories.mockResolvedValue(CATEGORIES);
    mockedFacets.mockResolvedValue(FACETS);
  });

  it('prefills the Core Identification form from the loaded material', async () => {
    mockedGet.mockResolvedValue(material());
    renderPage();

    expect(await screen.findByText('Edit Colorbond Roofing Sheet')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('material-form-name')).toHaveValue('Colorbond Roofing Sheet'),
    );
    expect(screen.getByTestId('material-form-price')).toHaveValue('42.50');
  });

  describe('Base Unit (FOR-411)', () => {
    it("labels a Master Catalogue item's unit as its Base Unit", async () => {
      mockedGet.mockResolvedValue(material({ companyId: null, uom: 'sheet' }));
      renderPage();

      expect(await screen.findByText('Base Unit')).toBeInTheDocument();
      expect(screen.getByTestId('material-form-base-unit-hint')).toHaveTextContent(
        'The one unit this item is counted in',
      );
      expect(screen.queryByText('Unit of Measure')).not.toBeInTheDocument();
    });

    it('says so when the stored unit is not in the unit list, and still saves other fields', async () => {
      mockedGet.mockResolvedValue(material({ companyId: null, uom: '4ft' }));
      mockedUpdate.mockResolvedValue(material({ companyId: null, uom: '4ft' }));
      renderPage();

      const hint = await screen.findByTestId('material-form-base-unit-hint');
      expect(hint).toHaveTextContent('"4ft" is not in the unit list');
      expect(hint).toHaveAttribute('role', 'alert');

      fireEvent.change(screen.getByTestId('material-form-name'), {
        target: { value: 'Renamed Sheet' },
      });
      fireEvent.click(screen.getByTestId('edit-material-core-submit'));

      // The old unit goes back unchanged: nothing is lost by editing another field.
      await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
      const [, input] = mockedUpdate.mock.calls[0] as [string, apiClient.UpdateMaterialInput];
      expect(input.uom).toBe('4ft');
    });

    it("keeps a private material's unit as a plain Unit of Measure", async () => {
      permissionSet.current = new Set(['material.update']);
      mockedGet.mockResolvedValue(material({ companyId: 'comp-1', status: 'PRIVATE', uom: '4ft' }));
      renderPage();

      expect(await screen.findByText('Unit of Measure')).toBeInTheDocument();
      expect(screen.queryByTestId('material-form-base-unit-hint')).not.toBeInTheDocument();
    });
  });

  it('clears the Material Type when the new category does not have it (FOR-434)', async () => {
    mockedCategories.mockResolvedValue([
      { id: 'cat-roofing', name: 'Roofing sheets', isActive: true, materialCount: 1 },
      { id: 'cat-cable', name: 'Cable', isActive: true, materialCount: 1 },
    ]);
    mockedFacets.mockResolvedValue({
      ...FACETS,
      materialTypes: ['Building Wire', 'Roofing'],
      materialTypesByCategory: { 'cat-roofing': ['Roofing'], 'cat-cable': ['Building Wire'] },
    });
    mockedGet.mockResolvedValue(material());
    mockedUpdate.mockResolvedValue(material());
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Roofing sheets/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Cable' }));

    fireEvent.click(screen.getByRole('button', { name: /Select material type/i }));
    expect(await screen.findByRole('option', { name: 'Building Wire' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Roofing' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('edit-material-core-submit'));
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    const [, input] = mockedUpdate.mock.calls[0] as [string, apiClient.UpdateMaterialInput];
    expect(input.categoryId).toBe('cat-cable');
    expect(input.materialType).toBe('');
  });

  it('saves an item that has no country of origin', async () => {
    mockedGet.mockResolvedValue(material({ countryOfOrigin: null }));
    mockedUpdate.mockResolvedValue(material({ countryOfOrigin: null }));
    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId('material-form-name')).toHaveValue('Colorbond Roofing Sheet'),
    );
    fireEvent.change(screen.getByTestId('material-form-name'), {
      target: { value: 'Renamed Sheet' },
    });
    fireEvent.click(screen.getByTestId('edit-material-core-submit'));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    const [, input] = mockedUpdate.mock.calls[0] as [string, apiClient.UpdateMaterialInput];
    expect(input.name).toBe('Renamed Sheet');
    expect(input).not.toHaveProperty('countryOfOrigin');
  });

  it('submits ONLY the Core-identification fields (no dimensions / properties)', async () => {
    mockedGet.mockResolvedValue(material());
    mockedUpdate.mockResolvedValue(material());
    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId('material-form-name')).toHaveValue('Colorbond Roofing Sheet'),
    );

    fireEvent.change(screen.getByTestId('material-form-name'), {
      target: { value: 'Renamed Sheet' },
    });
    fireEvent.click(screen.getByTestId('edit-material-core-submit'));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    const [id, input] = mockedUpdate.mock.calls[0] as [string, apiClient.UpdateMaterialInput];
    expect(id).toBe('mat-1');
    expect(input.name).toBe('Renamed Sheet');
    expect(input.categoryId).toBe('cat-roofing');
    expect(input.pricePerUnit).toBe(42.5);
    // The Edit-Core page does not own these sections.
    expect(input.dimensions).toBeUndefined();
    expect(input.properties).toBeUndefined();

    await screen.findByTestId('detail-page');
  });

  it('shows the "Changes submitted for review" modal when a contributor edits a PUBLIC material', async () => {
    // CA / PO: no approve permission, material is PUBLIC → change request created.
    permissionSet.current = new Set(['material.update']);
    mockedGet.mockResolvedValue(material({ status: 'PUBLIC' }));
    mockedUpdate.mockResolvedValue(material({ status: 'PUBLIC' }));
    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId('material-form-name')).toHaveValue('Colorbond Roofing Sheet'),
    );
    fireEvent.change(screen.getByTestId('material-form-name'), {
      target: { value: 'Renamed Sheet' },
    });
    fireEvent.click(screen.getByTestId('edit-material-core-submit'));

    expect(await screen.findByTestId('catalogue-success-changeSubmitted')).toBeInTheDocument();
    expect(screen.getByText('Changes submitted for review')).toBeInTheDocument();
    // The detail page is NOT shown; the modal owns the redirect.
    expect(screen.queryByTestId('detail-page')).not.toBeInTheDocument();
  });

  it('sends the change reason in the payload when a contributor edits a PUBLIC material', async () => {
    permissionSet.current = new Set(['material.update']);
    mockedGet.mockResolvedValue(material({ status: 'PUBLIC' }));
    mockedUpdate.mockResolvedValue(material({ status: 'PUBLIC' }));
    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId('material-form-name')).toHaveValue('Colorbond Roofing Sheet'),
    );
    // The reason field only appears on the change-request path.
    fireEvent.change(screen.getByTestId('change-reason-input'), {
      target: { value: 'Updated manufacturer code' },
    });
    fireEvent.click(screen.getByTestId('edit-material-core-submit'));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    const [, input] = mockedUpdate.mock.calls[0] as [string, apiClient.UpdateMaterialInput];
    expect(input.changeReason).toBe('Updated manufacturer code');
  });

  it('hides the change-reason field for an approver editing directly', async () => {
    // Super-Admin (has material.approve) edits directly — no approval queue, no reason.
    mockedGet.mockResolvedValue(material({ status: 'PUBLIC' }));
    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId('material-form-name')).toHaveValue('Colorbond Roofing Sheet'),
    );
    expect(screen.queryByTestId('change-reason-input')).not.toBeInTheDocument();
  });

  it('navigates straight to detail (no modal) when a contributor edits their own private material', async () => {
    permissionSet.current = new Set(['material.update']);
    mockedGet.mockResolvedValue(material({ status: 'PRIVATE' }));
    mockedUpdate.mockResolvedValue(material({ status: 'PRIVATE' }));
    renderPage();

    await waitFor(() =>
      expect(screen.getByTestId('material-form-name')).toHaveValue('Colorbond Roofing Sheet'),
    );
    fireEvent.click(screen.getByTestId('edit-material-core-submit'));

    await screen.findByTestId('detail-page');
    expect(screen.queryByTestId('catalogue-success-changeSubmitted')).not.toBeInTheDocument();
  });

  it('renders a not-found state on error', async () => {
    mockedGet.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
