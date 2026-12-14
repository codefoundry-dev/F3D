import * as apiClient from '@forethread/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import MatchReviewPage from './MatchReviewPage';

vi.mock('@forethread/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof apiClient>();
  return {
    ...actual,
    getSupplierListingReviews: vi.fn(),
    attachReviewedListing: vi.fn(),
    createItemForListing: vi.fn(),
    rejectListingCandidates: vi.fn(),
    setListingPack: vi.fn(),
    getMaterials: vi.fn(),
    getMaterialCategories: vi.fn(),
    previewCatalogueItemMerge: vi.fn(),
    mergeCatalogueItems: vi.fn(),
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
const mockedQueue = mocked(apiClient.getSupplierListingReviews);
const mockedAttach = mocked(apiClient.attachReviewedListing);
const mockedCreate = mocked(apiClient.createItemForListing);
const mockedReject = mocked(apiClient.rejectListingCandidates);
const mockedPack = mocked(apiClient.setListingPack);
const mockedMaterials = mocked(apiClient.getMaterials);
const mockedPreview = mocked(apiClient.previewCatalogueItemMerge);
const mockedMerge = mocked(apiClient.mergeCatalogueItems);

const item = (
  id: string,
  over: Partial<apiClient.CatalogueItemSummaryDto> = {},
): apiClient.CatalogueItemSummaryDto => ({
  id,
  internalId: `FT-${id}`,
  name: `Building Wire ${id}`,
  manufacturer: 'APEC Cables',
  manufacturerPartNumber: 'IVM105',
  uom: 'm',
  imageUrl: null,
  ...over,
});

const listing = (
  over: Partial<apiClient.SupplierListingReviewDto> = {},
): apiClient.SupplierListingReviewDto => ({
  id: 'l-1',
  supplier: { id: 'v-1', name: 'Uniquip' },
  supplierCode: 'TC25',
  productName: 'Building Wire 2.5mm 100M DRUM',
  manufacturer: null,
  manufacturerPartNumber: null,
  barcode: null,
  imageUrl: null,
  sellingUnit: null,
  packQuantity: null,
  suggestedPackQuantity: 100,
  suggestedSellingUnit: 'drum',
  suggestedBaseUnit: 'm',
  candidates: [
    { item: item('1'), confidence: 0.82, reason: 'PART_IN_NAME' },
    { item: item('2', { uom: 'ea' }), confidence: 0.6, reason: 'NAME' },
  ],
  item: null,
  ...over,
});

const queue = (
  items: apiClient.SupplierListingReviewDto[],
): apiClient.SupplierListingReviewQueueDto => ({
  items,
  meta: { page: 1, limit: 10, total: items.length, totalPages: 3 },
  counts: { REVIEW: 633, NO_MATCH: 863, PACK: 4 },
  suppliers: [
    { id: 'v-1', name: 'Uniquip' },
    { id: 'v-2', name: 'WAGO' },
  ],
});

const MERGE: apiClient.CatalogueItemMergeDto = {
  retired: item('9'),
  surviving: item('1'),
  counts: {
    listings: 2,
    materialRequestLines: 0,
    rfqLines: 1,
    purchaseOrderLines: 0,
    bomLines: 0,
    materialListItems: 0,
    favourites: 0,
  },
  blockers: [],
};

const lastQuery = () => mockedQueue.mock.calls[mockedQueue.mock.calls.length - 1]?.[0];
const byId = (id: string) => screen.getByTestId(id);

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <MatchReviewPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('MatchReviewPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissionSet.current = new Set(['material.manageSupplierListings']);
    mockedQueue.mockResolvedValue(queue([listing()]));
    mocked(apiClient.getMaterialCategories).mockResolvedValue([
      { id: 'cat-1', name: 'Cable', isActive: true, materialCount: 3 },
    ]);
    mockedMaterials.mockResolvedValue({
      items: [{ id: '9', name: 'Building Wire 9', internalId: 'FT-9', uom: 'm' }],
      meta: { page: 1, limit: 8, total: 1, totalPages: 1 },
    });
    mockedAttach.mockResolvedValue({ listingId: 'l-1', item: item('1') });
    mockedCreate.mockResolvedValue({ listingId: 'l-1', item: item('77') });
    mockedReject.mockResolvedValue({ listingId: 'l-1', item: null });
    mockedPack.mockResolvedValue({ listingId: 'l-1', item: item('1') });
    mockedPreview.mockResolvedValue(MERGE);
    mockedMerge.mockResolvedValue(MERGE);
  });

  it('is closed to anyone who cannot manage supplier listings', () => {
    permissionSet.current = new Set();
    renderPage();

    expect(screen.getByRole('alert').textContent).toContain('Only the super admin');
    expect(mockedQueue).not.toHaveBeenCalled();
  });

  it('lists held listings with their suggested items, how sure and why', async () => {
    renderPage();

    const card = await screen.findByTestId('review-l-1');
    expect(lastQuery()).toEqual({ view: 'REVIEW', page: 1, limit: 10 });
    expect(card.textContent).toContain('Building Wire 2.5mm 100M DRUM');
    expect(card.textContent).toContain('Uniquip · Code TC25');
    expect(card.textContent).toContain('FT-1 Building Wire 1');
    expect(card.textContent).toContain('82% sure · The part number is in the name');
    expect(card.textContent).toContain('60% sure · Similar name');
    expect(byId('match-review-view-REVIEW').textContent).toBe('Held for review (633)');
    expect(byId('match-review-view-PACK').textContent).toBe('Pack quantities (4)');
    // The surest item is the one chosen to start with.
    expect((byId('review-l-1-candidate-1') as HTMLInputElement).checked).toBe(true);
  });

  it('confirms the chosen item, with no pack quantity unless the person gives one', async () => {
    renderPage();

    fireEvent.click(await screen.findByTestId('review-l-1-attach'));

    await waitFor(() => expect(mockedAttach).toHaveBeenCalled());
    expect(mockedAttach.mock.calls[0].slice(0, 2)).toEqual(['l-1', { materialId: '1' }]);
    expect((await screen.findByTestId('match-review-done')).textContent).toBe(
      'Attached TC25 to FT-1 Building Wire 1.',
    );
  });

  it('sends the pack quantity read from the name only after "Use this"', async () => {
    renderPage();

    const suggestion = await screen.findByTestId('review-l-1-suggestion');
    expect(suggestion.textContent).toContain('Read from the name: 100 m per drum.');
    expect((byId('review-l-1-pack-quantity') as HTMLInputElement).value).toBe('');

    fireEvent.click(byId('review-l-1-use-suggestion'));
    fireEvent.click(byId('review-l-1-attach'));

    await waitFor(() => expect(mockedAttach).toHaveBeenCalled());
    expect(mockedAttach.mock.calls[0][1]).toEqual({
      materialId: '1',
      sellingUnit: 'drum',
      packQuantity: 100,
    });
  });

  it('warns when the name counts in a different unit from the chosen item', async () => {
    renderPage();

    await screen.findByTestId('review-l-1');
    expect(screen.queryByTestId('review-l-1-unit-differs')).toBeNull();

    fireEvent.click(byId('review-l-1-candidate-2'));

    expect(byId('review-l-1-unit-differs').textContent).toContain(
      'The name counts in Metre (m), but this item is counted in Each (ea).',
    );
  });

  it('refuses a pack quantity with no selling unit before anything is sent', async () => {
    renderPage();

    fireEvent.change(await screen.findByTestId('review-l-1-pack-quantity'), {
      target: { value: '100' },
    });
    fireEvent.click(byId('review-l-1-attach'));

    expect(byId('review-l-1-error').textContent).toBe(
      'Choose the selling unit for this pack quantity.',
    );
    expect(mockedAttach).not.toHaveBeenCalled();
  });

  it('attaches to a different item found by search', async () => {
    renderPage();

    fireEvent.click(await screen.findByTestId('review-l-1-other'));
    // Nothing is chosen yet, so nothing can be attached.
    fireEvent.click(byId('review-l-1-attach'));
    expect(byId('review-l-1-error').textContent).toBe('Choose an item first.');

    fireEvent.change(byId('review-l-1-picker-search'), { target: { value: 'FT-9' } });
    fireEvent.click(await screen.findByTestId('review-l-1-picker-choose-9'));
    fireEvent.click(byId('review-l-1-attach'));

    await waitFor(() => expect(mockedAttach).toHaveBeenCalled());
    expect(mockedMaterials.mock.calls[mockedMaterials.mock.calls.length - 1]?.[0]).toEqual({
      search: 'FT-9',
      status: 'PUBLIC',
      limit: 8,
    });
    expect(mockedAttach.mock.calls[0][1]).toEqual({ materialId: '9' });
  });

  it('shows the reason when a decision is refused', async () => {
    mockedAttach.mockRejectedValue({
      response: { data: { message: 'FT-1 already has a listing from this supplier.' } },
    });
    renderPage();

    fireEvent.click(await screen.findByTestId('review-l-1-attach'));

    expect((await screen.findByTestId('review-l-1-error')).textContent).toBeTruthy();
    expect(screen.queryByTestId('match-review-done')).toBeNull();
  });

  it('marks a listing as matching none of the suggested items', async () => {
    renderPage();

    fireEvent.click(await screen.findByTestId('review-l-1-reject'));

    await waitFor(() => expect(mockedReject).toHaveBeenCalled());
    expect(mockedReject.mock.calls[0][0]).toBe('l-1');
    expect((await screen.findByTestId('match-review-done')).textContent).toBe(
      'Marked TC25 as no match.',
    );
  });

  it('makes the listing a new item, and needs a name and a Base Unit first', async () => {
    renderPage();

    fireEvent.click(await screen.findByTestId('review-l-1-create'));
    expect((byId('review-l-1-name') as HTMLInputElement).value).toBe(
      'Building Wire 2.5mm 100M DRUM',
    );
    // A pack is not a unit an item is counted in.
    const units = within(byId('review-l-1-base-unit')).getAllByRole('option');
    expect(units.map((o) => (o as HTMLOptionElement).value)).not.toContain('drum');

    fireEvent.click(byId('review-l-1-create-confirm'));
    expect(byId('review-l-1-error').textContent).toBe("Choose the new item's Base Unit.");

    fireEvent.change(byId('review-l-1-name'), { target: { value: ' Building Wire 2.5mm ' } });
    fireEvent.change(byId('review-l-1-base-unit'), { target: { value: 'm' } });
    fireEvent.change(byId('review-l-1-manufacturer'), { target: { value: 'APEC Cables' } });
    fireEvent.change(await screen.findByTestId('review-l-1-category'), {
      target: { value: 'cat-1' },
    });
    fireEvent.click(byId('review-l-1-use-suggestion'));
    fireEvent.click(byId('review-l-1-create-confirm'));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    expect(mockedCreate.mock.calls[0].slice(0, 2)).toEqual([
      'l-1',
      {
        name: 'Building Wire 2.5mm',
        uom: 'm',
        categoryId: 'cat-1',
        manufacturer: 'APEC Cables',
        manufacturerPartNumber: null,
        sellingUnit: 'drum',
        packQuantity: 100,
      },
    ]);
    expect((await screen.findByTestId('match-review-done')).textContent).toBe(
      'Created FT-77 Building Wire 77 and attached TC25.',
    );
  });

  it('filters by supplier, searches, pages and changes list', async () => {
    renderPage();
    await screen.findByTestId('review-l-1');

    fireEvent.click(byId('match-review-next'));
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 2 }));

    fireEvent.change(byId('match-review-supplier'), { target: { value: 'v-2' } });
    await waitFor(() => expect(lastQuery()).toMatchObject({ supplierId: 'v-2', page: 1 }));

    fireEvent.change(byId('match-review-search'), { target: { value: ' tc25 ' } });
    await waitFor(() => expect(lastQuery()).toMatchObject({ search: 'tc25', supplierId: 'v-2' }));

    mockedQueue.mockResolvedValue(queue([]));
    fireEvent.click(byId('match-review-view-NO_MATCH'));
    await waitFor(() => expect(lastQuery()).toMatchObject({ view: 'NO_MATCH', page: 1 }));
    expect((await screen.findByTestId('match-review-empty')).textContent).toBe(
      'No listings are without a match.',
    );
  });

  it('confirms, corrects or dismisses a pack quantity on an attached listing', async () => {
    mockedQueue.mockResolvedValue(queue([listing({ candidates: [], item: item('1') })]));
    renderPage();

    fireEvent.click(await screen.findByTestId('match-review-view-PACK'));
    const card = await screen.findByTestId('review-l-1');
    await waitFor(() => expect(card.textContent).toContain('Attached to'));
    expect(screen.queryByTestId('review-l-1-attach')).toBeNull();

    // Nothing typed: there is nothing to save.
    fireEvent.click(byId('review-l-1-save-pack'));
    expect(byId('review-l-1-error').textContent).toBe('Enter a pack quantity above zero.');

    fireEvent.click(byId('review-l-1-use-suggestion'));
    fireEvent.change(byId('review-l-1-pack-quantity'), { target: { value: '250' } });
    fireEvent.click(byId('review-l-1-save-pack'));
    await waitFor(() => expect(mockedPack).toHaveBeenCalledTimes(1));
    expect(mockedPack.mock.calls[0].slice(0, 2)).toEqual([
      'l-1',
      { sellingUnit: 'drum', packQuantity: 250 },
    ]);

    fireEvent.click(byId('review-l-1-dismiss-pack'));
    await waitFor(() => expect(mockedPack).toHaveBeenCalledTimes(2));
    expect(mockedPack.mock.calls[1].slice(0, 2)).toEqual(['l-1', {}]);
  });

  describe('merging two items', () => {
    async function chooseBoth() {
      renderPage();
      await screen.findByTestId('merge-items-section');
      fireEvent.change(byId('merge-retire-search'), { target: { value: 'wire 9' } });
      fireEvent.click(await screen.findByTestId('merge-retire-choose-9'));
      fireEvent.change(byId('merge-keep-search'), { target: { value: 'wire 9' } });
      fireEvent.click(await screen.findByTestId('merge-keep-choose-9'));
    }

    it('shows what will move, then merges after a second confirmation', async () => {
      await chooseBoth();

      const preview = await screen.findByTestId('merge-preview');
      expect(mockedPreview.mock.calls[0][0]).toEqual({ retiredId: '9', survivingId: '9' });
      expect(preview.textContent).toContain('What will move to FT-1');
      expect(preview.textContent).toContain('2 supplier listings');
      expect(preview.textContent).toContain('1 draft RFQ line');
      expect(preview.textContent).not.toContain('purchase order');
      expect(preview.textContent).toContain('A merge cannot be undone.');

      fireEvent.click(byId('merge-start'));
      expect(mockedMerge).not.toHaveBeenCalled();
      fireEvent.click(byId('merge-confirm'));

      await waitFor(() => expect(mockedMerge).toHaveBeenCalled());
      expect(mockedMerge.mock.calls[0][0]).toEqual({ retiredId: '9', survivingId: '9' });
      expect((await screen.findByTestId('merge-done')).textContent).toBe(
        'FT-9 was merged into FT-1.',
      );
    });

    it('says why two items cannot be merged, and offers no merge button', async () => {
      mockedPreview.mockResolvedValue({
        ...MERGE,
        retired: item('9', { uom: 'ea' }),
        blockers: [
          { code: 'DIFFERENT_BASE_UNIT' },
          { code: 'SUPPLIER_LISTED_ON_BOTH', suppliers: ['Sparky Direct', 'WAGO'] },
        ],
      });
      await chooseBoth();

      const blockers = await screen.findByTestId('merge-blockers');
      expect(blockers.textContent).toContain('different Base Units (ea and m)');
      expect(blockers.textContent).toContain('a listing from Sparky Direct, WAGO');
      expect(screen.queryByTestId('merge-start')).toBeNull();
    });

    it('shows the reason when the merge is refused', async () => {
      mockedMerge.mockRejectedValue({
        response: { data: { message: 'These two items cannot be merged.' } },
      });
      await chooseBoth();

      fireEvent.click(await screen.findByTestId('merge-start'));
      fireEvent.click(byId('merge-confirm'));

      expect((await screen.findByTestId('merge-error')).textContent).toBeTruthy();
      expect(screen.queryByTestId('merge-done')).toBeNull();
    });
  });
});
