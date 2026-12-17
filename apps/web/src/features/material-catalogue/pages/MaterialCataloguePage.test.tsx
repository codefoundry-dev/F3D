import * as apiClient from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import MaterialCataloguePage from './MaterialCataloguePage';

// ── Mocks ──────────────────────────────────────────────────────────────
vi.mock('@forethread/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof apiClient>();
  return {
    ...actual,
    getMaterials: vi.fn(),
    getMaterialCategories: vi.fn(),
    getMaterialFacets: vi.fn(),
    getMaterialSuggestions: vi.fn(),
    approveMaterial: vi.fn(),
    rejectMaterial: vi.fn(),
    archiveMaterial: vi.fn(),
    restoreMaterial: vi.fn(),
    deleteMaterial: vi.fn(),
  };
});

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => mockNavigate };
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

const mockedGetMaterials = apiClient.getMaterials as unknown as Mock<(...args: never[]) => unknown>;
const mockedGetCategories = apiClient.getMaterialCategories as unknown as ReturnType<typeof vi.fn>;
const mockedGetFacets = apiClient.getMaterialFacets as unknown as ReturnType<typeof vi.fn>;
const mockedGetSuggestions = apiClient.getMaterialSuggestions as unknown as ReturnType<
  typeof vi.fn
>;
const mockedArchive = apiClient.archiveMaterial as unknown as ReturnType<typeof vi.fn>;

function suggestion(
  over: Partial<apiClient.MaterialSuggestionDto> = {},
): apiClient.MaterialSuggestionDto {
  return {
    id: 's-1',
    name: 'Paint Primer White 5-Gal',
    categoryName: 'Paint & coatings',
    uom: 'gal',
    description: 'Interior/exterior primer',
    imageUrl: null,
    ...over,
  };
}

function listItem(over: Partial<apiClient.MaterialListItemDto>): apiClient.MaterialListItemDto {
  return {
    id: 'm-1',
    name: 'Portland Cement',
    categoryId: 'c-1',
    categoryName: 'Concrete & cement',
    status: 'PUBLIC',
    createdAt: '2026-03-28T00:00:00.000Z',
    updatedAt: '2026-03-28T00:00:00.000Z',
    uom: 'bag',
    upc: 'CEM-001',
    manufacturer: 'LafargeHolcim',
    materialType: 'Cement',
    countryOfOrigin: 'Australia',
    pricePerUnit: '12.50',
    currency: 'USD',
    imageUrl: null,
    ...over,
  };
}

function page(
  items: Partial<apiClient.MaterialListItemDto>[],
  total = items.length,
): apiClient.PaginatedMaterialsResponse {
  return {
    items: items.map((m) => listItem(m)),
    meta: { page: 1, limit: 25, total, totalPages: Math.max(1, Math.ceil(total / 25)) },
  };
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MaterialCataloguePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('MaterialCataloguePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissionSet.current = new Set();
    window.localStorage.clear();
    mockedGetCategories.mockResolvedValue([
      { id: 'c-1', name: 'Concrete & cement', isActive: true, materialCount: 0 },
    ]);
    mockedGetFacets.mockResolvedValue({
      manufacturers: [],
      uoms: [],
      materialTypes: [],
      countriesOfOrigin: [],
    });
    mockedGetSuggestions.mockResolvedValue({
      results: [],
      frequentlyUsed: [],
      recentlyUsed: [],
    });
  });

  it('renders the table rows from the materials query', async () => {
    mockedGetMaterials.mockResolvedValue(page([{ name: 'Portland Cement', upc: 'CEM-001' }]));

    renderPage();

    expect(await screen.findByText('Portland Cement')).toBeInTheDocument();
    expect(screen.getByText('CEM-001')).toBeInTheDocument();
    // Price formatted with currency symbol.
    expect(screen.getByText('$12.50')).toBeInTheDocument();
  });

  describe('units to fix (FOR-411)', () => {
    const facetsWith = (unitsToFix: number) => ({
      manufacturers: [],
      uoms: [],
      materialTypes: [],
      countriesOfOrigin: [],
      unitsToFix,
    });

    it('tells the super admin how many items have a unit off the list and filters to them', async () => {
      permissionSet.current = new Set(['material.approve']);
      mockedGetFacets.mockResolvedValue(facetsWith(2));
      mockedGetMaterials.mockResolvedValue(page([{ name: 'Portland Cement' }]));

      renderPage();

      const banner = await screen.findByTestId('units-to-fix-banner');
      expect(banner).toHaveTextContent(
        '2 Master Catalogue items have a unit that is not in the unit list.',
      );
      const listCalls = () =>
        mockedGetMaterials.mock.calls
          .map(([params]) => params as apiClient.MaterialListQueryParams)
          .filter((params) => params.status === 'PUBLIC');
      expect(listCalls().some((params) => params.unitNotInList)).toBe(false);

      fireEvent.click(screen.getByTestId('units-to-fix-toggle'));

      await waitFor(() => expect(listCalls().some((params) => params.unitNotInList)).toBe(true));
      expect(screen.getByTestId('units-to-fix-banner')).toHaveTextContent(
        'Showing only the items whose unit is not in the unit list',
      );
      expect(screen.getByTestId('units-to-fix-toggle')).toHaveTextContent('Show all items');
    });

    it('says nothing when every unit is on the list, or to anyone but the super admin', async () => {
      permissionSet.current = new Set(['material.approve']);
      mockedGetFacets.mockResolvedValue(facetsWith(0));
      mockedGetMaterials.mockResolvedValue(page([{ name: 'Portland Cement' }]));
      const first = renderPage();
      await screen.findByText('Portland Cement');
      expect(screen.queryByTestId('units-to-fix-banner')).not.toBeInTheDocument();
      first.unmount();

      permissionSet.current = new Set();
      mockedGetFacets.mockResolvedValue(facetsWith(2));
      renderPage();
      await screen.findByText('Portland Cement');
      expect(screen.queryByTestId('units-to-fix-banner')).not.toBeInTheDocument();
    });
  });

  it('hides the Pending and Archived tabs without material.approve', async () => {
    mockedGetMaterials.mockResolvedValue(page([{ name: 'Portland Cement' }]));

    renderPage();
    await screen.findByText('Portland Cement');

    expect(screen.getByTestId('material-tab-public')).toBeInTheDocument();
    expect(screen.queryByTestId('material-tab-pending')).not.toBeInTheDocument();
    expect(screen.queryByTestId('material-tab-archived')).not.toBeInTheDocument();
  });

  it('shows the approval tabs and pending cards with material.approve', async () => {
    permissionSet.current = new Set(['material.approve']);
    mockedGetMaterials.mockImplementation((params?: apiClient.MaterialListQueryParams) => {
      if (params?.status === 'PENDING_APPROVAL') {
        return Promise.resolve(
          page([{ id: 'p-1', name: 'Fibre Cement Cladding', status: 'PENDING_APPROVAL' }]),
        );
      }
      return Promise.resolve(page([{ name: 'Portland Cement' }]));
    });

    renderPage();
    await screen.findByText('Portland Cement');

    expect(screen.getByTestId('material-tab-pending')).toBeInTheDocument();
    expect(screen.getByTestId('material-tab-archived')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('material-tab-pending'));

    expect(await screen.findByTestId('pending-list')).toBeInTheDocument();
    expect(screen.getByText('Fibre Cement Cladding')).toBeInTheDocument();
  });

  it('hides the row kebab actions when archive/delete permissions are absent', async () => {
    mockedGetMaterials.mockResolvedValue(page([{ id: 'm-1', name: 'Portland Cement' }]));

    renderPage();
    await screen.findByText('Portland Cement');

    // No kebab (Actions menu) without archive/delete, but View is always present.
    expect(screen.getByTestId('material-view-m-1')).toBeInTheDocument();
    expect(screen.queryByLabelText('Actions')).not.toBeInTheDocument();
    expect(screen.queryByTestId('material-edit-m-1')).not.toBeInTheDocument();
  });

  it('opens the archive confirm modal and calls the mutation on confirm', async () => {
    permissionSet.current = new Set(['material.archive']);
    // companyId set = a row this company owns. A contractor's archive action is
    // ownership-gated, so a companyId-less (public) row would offer no kebab.
    mockedGetMaterials.mockResolvedValue(
      page([{ id: 'm-1', name: 'Portland Cement', companyId: 'comp-1' }]),
    );
    mockedArchive.mockResolvedValue(listItem({ id: 'm-1', status: 'ARCHIVED' }));

    renderPage();
    await screen.findByText('Portland Cement');

    fireEvent.click(screen.getByLabelText('Actions'));
    fireEvent.click(await screen.findByText('Archive'));

    const modal = await screen.findByTestId('confirm-material-modal');
    expect(within(modal).getByText('Archive Material')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('confirm-material-action'));

    await waitFor(() => expect(mockedArchive).toHaveBeenCalledWith('m-1', expect.anything()));
  });

  it('shows the create + upload buttons gated by permissions', async () => {
    permissionSet.current = new Set(['material.create', 'material.import']);
    mockedGetMaterials.mockResolvedValue(page([{ name: 'Portland Cement' }]));

    renderPage();
    await screen.findByText('Portland Cement');

    expect(screen.getByTestId('material-create')).toBeInTheDocument();
    expect(screen.getByTestId('material-upload')).toBeInTheDocument();
  });

  it('offers "Manage categories" only with material.manageCategories (FOR-362)', async () => {
    permissionSet.current = new Set(['material.create']);
    mockedGetMaterials.mockResolvedValue(page([{ name: 'Portland Cement' }]));

    const { unmount } = renderPage();
    await screen.findByText('Portland Cement');
    expect(screen.queryByTestId('material-manage-categories')).not.toBeInTheDocument();
    unmount();

    permissionSet.current = new Set(['material.approve', 'material.manageCategories']);
    renderPage();
    fireEvent.click(await screen.findByTestId('material-manage-categories'));
    expect(await screen.findByTestId('manage-categories')).toBeInTheDocument();
  });

  it('renders the facet filters as searchable dropdowns sourced from the facets endpoint (US 4.04)', async () => {
    mockedGetMaterials.mockResolvedValue(
      page([
        { id: 'm-1', name: 'Portland Cement', manufacturer: 'LafargeHolcim', uom: 'bag' },
        { id: 'm-2', name: 'Rebar', manufacturer: 'Nucor Steel', uom: 'ton' },
      ]),
    );
    // Facets come from the dedicated endpoint — the full distinct set, not just
    // the values on the current page of results.
    mockedGetFacets.mockResolvedValue({
      manufacturers: ['LafargeHolcim', 'Nucor Steel'],
      uoms: ['bag', 'ton'],
      materialTypes: [],
      countriesOfOrigin: [],
    });

    renderPage();
    await screen.findByText('Portland Cement');

    // Open the manufacturer facet — a searchable combobox, not a free-text input.
    const manufacturer = screen.getByTestId('filter-manufacturer');
    fireEvent.click(within(manufacturer).getByRole('button'));

    // Options are the sorted-unique manufacturers derived from the facets fetch.
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getByRole('option', { name: 'LafargeHolcim' })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: 'Nucor Steel' })).toBeInTheDocument();

    // The dropdown is searchable — typing narrows the options.
    fireEvent.change(within(listbox).getByPlaceholderText('Manufacturer'), {
      target: { value: 'nucor' },
    });
    expect(
      within(listbox).queryByRole('option', { name: 'LafargeHolcim' }),
    ).not.toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: 'Nucor Steel' })).toBeInTheDocument();
  });

  it('lists the Material Types of the chosen category, and drops one of another category (FOR-434)', async () => {
    mockedGetCategories.mockResolvedValue([
      { id: 'c-cable', name: 'Cable', isActive: true, materialCount: 2 },
      { id: 'c-lamps', name: 'Lamps', isActive: true, materialCount: 1 },
    ]);
    mockedGetMaterials.mockResolvedValue(page([{ name: 'Portland Cement' }]));
    mockedGetFacets.mockResolvedValue({
      manufacturers: [],
      uoms: [],
      materialTypes: ['Building Wire', 'LED lamp'],
      materialTypesByCategory: { 'c-cable': ['Building Wire'], 'c-lamps': ['LED lamp'] },
      countriesOfOrigin: [],
      unitsToFix: 0,
    });
    const lastQuery = () => mockedGetMaterials.mock.calls.slice(-1)[0]?.[0];
    const pick = async (testId: string, name: string) => {
      fireEvent.click(within(screen.getByTestId(testId)).getByRole('button'));
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name }));
    };

    renderPage();
    await screen.findByText('Portland Cement');

    await pick('filter-material-type', 'Building Wire');
    await waitFor(() => expect(lastQuery()).toMatchObject({ materialType: 'Building Wire' }));

    await pick('filter-category', 'Lamps');
    await waitFor(() => expect(lastQuery()).toMatchObject({ categoryId: 'c-lamps' }));
    expect(lastQuery()).toMatchObject({ materialType: undefined });

    fireEvent.click(within(screen.getByTestId('filter-material-type')).getByRole('button'));
    const types = await screen.findByRole('listbox');
    expect(within(types).getByRole('option', { name: 'LED lamp' })).toBeInTheDocument();
    expect(within(types).queryByRole('option', { name: 'Building Wire' })).not.toBeInTheDocument();
  });

  it('opens the search dropdown with grouped suggestions when the input is focused', async () => {
    mockedGetMaterials.mockResolvedValue(page([{ name: 'Portland Cement' }]));
    mockedGetSuggestions.mockResolvedValue({
      results: [suggestion({ id: 's-1', name: 'Paint Primer White 5-Gal' })],
      frequentlyUsed: [],
      recentlyUsed: [],
    });

    renderPage();
    await screen.findByText('Portland Cement');

    const input = screen.getByTestId('material-search');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'paint' } });

    expect(await screen.findByTestId('material-search-dropdown')).toBeInTheDocument();
    expect(await screen.findByText('Paint Primer White 5-Gal')).toBeInTheDocument();
    await waitFor(() => expect(mockedGetSuggestions).toHaveBeenCalledWith({ q: 'paint' }));
  });

  it('navigates to the material detail when a search result is selected', async () => {
    mockedGetMaterials.mockResolvedValue(page([{ name: 'Portland Cement' }]));
    mockedGetSuggestions.mockResolvedValue({
      results: [suggestion({ id: 's-9', name: 'Paint Primer White 5-Gal' })],
      frequentlyUsed: [],
      recentlyUsed: [],
    });

    renderPage();
    await screen.findByText('Portland Cement');

    const input = screen.getByTestId('material-search');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'paint' } });

    const result = await screen.findByTestId('material-search-result-s-9');
    fireEvent.mouseDown(result);

    expect(mockNavigate).toHaveBeenCalledWith('/material-catalogue/s-9');
  });

  it('shows the no-results empty state when a committed search returns zero rows (US 4.04)', async () => {
    // Default (empty) page for the search query; a row for the initial load.
    mockedGetMaterials.mockImplementation((params?: apiClient.MaterialListQueryParams) => {
      if (params?.search === 'zzz') return Promise.resolve(page([]));
      return Promise.resolve(page([{ name: 'Portland Cement' }]));
    });

    renderPage();
    await screen.findByText('Portland Cement');

    fireEvent.change(screen.getByTestId('material-search'), { target: { value: 'zzz' } });

    const empty = await screen.findByTestId('material-no-results');
    expect(empty).toHaveTextContent('No results found');
    expect(empty).toHaveTextContent('matching "zzz"');
    // Table + pagination are replaced by the empty state.
    expect(screen.queryByTestId('material-table')).not.toBeInTheDocument();
  });

  // The Global Materials tab lists only PUBLIC rows, so a company's own
  // materials (uploads, create wizard, BOM/RFQ quick-add) are reachable only
  // through the Material list tab's "All company materials" drilldown.
  it('drills from the Material list tab into the company PRIVATE catalogue', async () => {
    mockedGetMaterials.mockImplementation((params?: apiClient.MaterialListQueryParams) => {
      if (params?.status === 'PRIVATE') {
        return Promise.resolve(
          page([{ id: 'm-priv', name: 'Site-mixed Grout', status: 'PRIVATE' }]),
        );
      }
      return Promise.resolve(page([{ name: 'Portland Cement' }]));
    });

    renderPage();
    await screen.findByText('Portland Cement');

    fireEvent.click(screen.getByTestId('material-tab-materialList'));
    fireEvent.click(await screen.findByTestId('material-lists-all-company'));

    expect(await screen.findByText('Site-mixed Grout')).toBeInTheDocument();
    expect(screen.getByText('All company materials')).toBeInTheDocument();
    expect(mockedGetMaterials).toHaveBeenCalledWith(expect.objectContaining({ status: 'PRIVATE' }));

    // The drilldown is not a tab — nothing in the tab bar is selected for it, and
    // the back link returns to the lists.
    expect(screen.queryByTestId('material-tab-companyMaterials')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('company-materials-back'));
    expect(await screen.findByTestId('material-lists-panel')).toBeInTheDocument();
  });

  // Archiving is the only way for a company to retire a material a document
  // already references, so the archive has to be reachable — otherwise archiving
  // would be a one-way trip.
  it('reaches the company archive from the drilldown and offers restore there', async () => {
    permissionSet.current = new Set(['material.archive', 'material.restore', 'material.delete']);
    mockedGetMaterials.mockImplementation((params?: apiClient.MaterialListQueryParams) => {
      if (params?.status === 'PRIVATE') {
        return Promise.resolve(
          page([
            { id: 'm-priv', name: 'Site-mixed Grout', status: 'PRIVATE', companyId: 'comp-1' },
          ]),
        );
      }
      if (params?.status === 'ARCHIVED') {
        return Promise.resolve(
          page([
            { id: 'm-arch', name: 'Retired Sealant', status: 'ARCHIVED', companyId: 'comp-1' },
          ]),
        );
      }
      return Promise.resolve(page([{ name: 'Portland Cement' }]));
    });

    renderPage();
    await screen.findByText('Portland Cement');

    fireEvent.click(screen.getByTestId('material-tab-materialList'));
    fireEvent.click(await screen.findByTestId('material-lists-all-company'));
    await screen.findByText('Site-mixed Grout');

    // Own private row → the destructive actions are offered.
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    expect(screen.getByText('Archive')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('company-view-companyArchived'));

    expect(await screen.findByText('Retired Sealant')).toBeInTheDocument();
    expect(mockedGetMaterials).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'ARCHIVED' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    expect(screen.getByText('Restore')).toBeInTheDocument();
  });

  it('withholds archive/delete from a contractor on the shared public catalogue', async () => {
    permissionSet.current = new Set(['material.archive', 'material.delete']);
    // companyId null = the shared public catalogue, read-only for contractors.
    mockedGetMaterials.mockResolvedValue(
      page([{ id: 'm-1', name: 'Portland Cement', status: 'PUBLIC', companyId: null }]),
    );

    renderPage();
    await screen.findByText('Portland Cement');

    // Every kebab action was gated out, so no kebab renders.
    expect(screen.queryByRole('button', { name: 'Actions' })).not.toBeInTheDocument();
  });

  it('does not show an empty "New submissions" section on the pending tab', async () => {
    // Company materials are private and no longer queued for publication, so an
    // empty queue must not imply an approval step that no longer exists.
    permissionSet.current = new Set(['material.approve']);
    mockedGetMaterials.mockImplementation((params?: apiClient.MaterialListQueryParams) => {
      if (params?.status === 'PENDING_APPROVAL') return Promise.resolve(page([]));
      return Promise.resolve(page([{ name: 'Portland Cement' }]));
    });

    renderPage();
    await screen.findByText('Portland Cement');
    fireEvent.click(screen.getByTestId('material-tab-pending'));

    await screen.findByTestId('pending-tab');
    await waitFor(() => expect(screen.queryByText('New submissions')).not.toBeInTheDocument());
  });
});
